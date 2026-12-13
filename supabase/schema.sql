begin;

create table public.profiles (
  id uuid primary key,
  username text not null unique check (username collate "C" ~ '^[a-z0-9_.]{3,24}$'),
  key_hash bytea not null check (octet_length(key_hash) = 32),
  unique (id, username)
);

create table public.groups (
  id uuid primary key,
  name text not null check (btrim(name) <> ''),
  creator_profile_id uuid references public.profiles(id),
  archived_at timestamptz
);

create table public.members (
  id uuid primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  profile_id uuid,
  username text,
  constraint members_profile_username_fkey
    foreign key (profile_id, username) references public.profiles(id, username) match full,
  constraint members_group_profile_key unique (group_id, profile_id)
);

create table public.availability (
  member_id uuid not null references public.members(id) on delete cascade,
  date date not null,
  start_time text not null check (start_time ~ '^([01][0-9]|2[0-3]):(00|15|30|45)$'),
  end_time text not null check (end_time ~ '^(([01][0-9]|2[0-3]):(00|15|30|45)|24:00)$'),
  status text not null check (status in ('free', 'busy', 'unsure')),
  primary key (member_id, date, start_time, end_time, status),
  check (start_time collate "C" < end_time collate "C")
);

create table public.events (
  id uuid primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  date date not null,
  start_time text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text check (end_time ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'),
  location text not null default '',
  map_link text check (map_link ~* '^https?://[^[:space:]]+$'),
  notes text not null default '',
  check (start_time collate "C" < end_time collate "C")
);

create table public.rsvps (
  event_id uuid not null references public.events(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  response text not null check (response in ('going', 'maybe', 'cant')),
  primary key (event_id, member_id)
);

create index members_group_id_idx on public.members (group_id);
create index events_group_id_date_start_idx on public.events (group_id, date, start_time);
create index rsvps_member_id_idx on public.rsvps (member_id);

create index groups_creator_profile_id_idx on public.groups (creator_profile_id);
create index members_profile_id_idx on public.members (profile_id);

create schema hangout_private;
revoke all on schema hangout_private from public;
grant usage on schema hangout_private to anon;

create function hangout_private.request_group_id()
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when headers.group_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then headers.group_id::uuid
  end
  from (
    select nullif(current_setting('request.headers', true), '')::jsonb
      ->> 'x-hangout-group' as group_id
  ) as headers;
$$;

revoke all on function hangout_private.request_group_id() from public, anon, authenticated;
grant execute on function hangout_private.request_group_id() to anon;

create function hangout_private.request_profile_claim()
returns table (profile_id uuid, key_hash bytea)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    case when h.profile_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then h.profile_id::uuid end,
    case when h.profile_key ~ '^[0-9a-f]{64}$'
      then sha256(decode(h.profile_key, 'hex')) end
  from (
    select headers ->> 'x-hangout-profile-id' as profile_id,
      headers ->> 'x-hangout-profile-key' as profile_key
    from (select nullif(current_setting('request.headers', true), '')::jsonb as headers) request
  ) h;
$$;

create function hangout_private.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  join hangout_private.request_profile_claim() c
    on c.profile_id = p.id and c.key_hash = p.key_hash;
$$;

create function hangout_private.register_profile(p_profile_id uuid, p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  claim record;
  profile jsonb;
begin
  select * into claim from hangout_private.request_profile_claim();
  if p_profile_id is null or claim.profile_id is distinct from p_profile_id or claim.key_hash is null then
    raise exception 'profile_proof_required' using errcode = '42501';
  end if;
  if p_username is null or p_username collate "C" !~ '^[a-z0-9_.]{3,24}$' then
    raise exception 'invalid_username' using errcode = '22023';
  end if;

  insert into public.profiles (id, username, key_hash)
  values (p_profile_id, p_username, claim.key_hash)
  on conflict (id) do nothing;

  select jsonb_build_object('id', p.id, 'username', p.username) into profile
  from public.profiles p
  where p.id = p_profile_id and p.key_hash = claim.key_hash and p.username = p_username;
  if profile is null then
    raise exception 'profile_already_registered' using errcode = '23505';
  end if;
  return profile;
end;
$$;

create function public.register_profile(p_profile_id uuid, p_username text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select hangout_private.register_profile(p_profile_id, p_username);
$$;

create function public.recover_profile()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'username', p.username)
  from public.profiles p
  where p.id = (select hangout_private.current_profile_id());
$$;

create function hangout_private.lock_active_group()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  requested_group_id uuid := hangout_private.request_group_id();
  archive_time timestamptz;
begin
  if requested_group_id is null or hangout_private.current_profile_id() is null then
    return false;
  end if;
  select g.archived_at into archive_time
  from public.groups g where g.id = requested_group_id for share;
  if archive_time is not null then
    raise exception 'group_archived' using errcode = 'P0001';
  end if;
  return found;
end;
$$;

create function hangout_private.lock_owned_member(p_member_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  profile uuid := hangout_private.current_profile_id();
  requested_group_id uuid := hangout_private.request_group_id();
begin
  if profile is null or not hangout_private.lock_active_group() then
    return false;
  end if;
  perform 1 from public.members m
  where m.id = p_member_id and m.group_id = requested_group_id and m.profile_id = profile for share;
  return found;
end;
$$;

create function hangout_private.can_edit_current_group()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.groups g
    where g.id = (select hangout_private.request_group_id())
      and (
        g.creator_profile_id = (select hangout_private.current_profile_id())
        or exists (
          select 1 from public.members m
          where m.group_id = g.id and m.profile_id = (select hangout_private.current_profile_id())
        )
      )
  );
$$;

create function public.set_group_archived(p_group_id uuid, p_archived boolean)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  group_record jsonb;
begin
  if p_group_id is distinct from hangout_private.request_group_id() or p_archived is null then
    raise exception 'archive_not_allowed' using errcode = '42501';
  end if;

  update public.groups
  set archived_at = case when p_archived then coalesce(archived_at, statement_timestamp()) else null end
  where id = p_group_id
  returning jsonb_build_object(
    'id', id, 'name', name, 'creator_profile_id', creator_profile_id, 'archived_at', archived_at
  ) into group_record;

  if group_record is null then
    raise exception 'archive_not_allowed' using errcode = '42501';
  end if;
  return group_record;
end;
$$;

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.members enable row level security;
alter table public.availability enable row level security;
alter table public.events enable row level security;
alter table public.rsvps enable row level security;

revoke all on table public.profiles, public.groups, public.members, public.availability, public.events, public.rsvps
  from public, anon, authenticated;
grant usage on schema public to anon;
grant select (id, username) on table public.profiles to anon;
grant select, insert on table public.groups, public.members to anon;
grant update (archived_at) on table public.groups to anon;
grant update (profile_id, username) on table public.members to anon;
grant select, insert, delete on table public.availability to anon;
grant select, insert, delete on table public.events to anon;
grant update (title, date, start_time, end_time, location, map_link, notes) on table public.events to anon;
grant select, insert, update on table public.rsvps to anon;

create policy own_profile_read on public.profiles
  for select to anon using (id = (select hangout_private.current_profile_id()));

create policy group_read on public.groups
  for select to anon using (
    id = (select hangout_private.request_group_id())
    or creator_profile_id = (select hangout_private.current_profile_id())
    or exists (
      select 1 from public.members m
      where m.group_id = groups.id and m.profile_id = (select hangout_private.current_profile_id())
    )
  );

create policy group_create on public.groups
  for insert to anon with check (
    id = (select hangout_private.request_group_id())
    and creator_profile_id = (select hangout_private.current_profile_id())
    and archived_at is null
  );

create policy group_archive on public.groups
  for update to anon
  using (
    id = (select hangout_private.request_group_id())
    and (
      creator_profile_id = (select hangout_private.current_profile_id())
      or exists (
        select 1 from public.members m
        where m.group_id = groups.id and m.profile_id = (select hangout_private.current_profile_id())
      )
    )
  )
  with check (id = (select hangout_private.request_group_id()));

create policy member_read on public.members
  for select to anon using (
    group_id = (select hangout_private.request_group_id())
    or profile_id = (select hangout_private.current_profile_id())
  );

create policy member_join on public.members
  for insert to anon with check (
    group_id = (select hangout_private.request_group_id())
    and profile_id = (select hangout_private.current_profile_id())
    and (select hangout_private.lock_active_group())
  );

create policy member_claim on public.members
  for update to anon
  using (
    group_id = (select hangout_private.request_group_id())
    and profile_id is null
    and (select hangout_private.lock_active_group())
  )
  with check (
    group_id = (select hangout_private.request_group_id())
    and profile_id = (select hangout_private.current_profile_id())
  );

create policy availability_read on public.availability
  for select to anon using (
    member_id in (
      select id from public.members where group_id = (select hangout_private.request_group_id())
    )
  );

create policy availability_add on public.availability
  for insert to anon with check (hangout_private.lock_owned_member(member_id));

create policy availability_remove on public.availability
  for delete to anon using (hangout_private.lock_owned_member(member_id));

create policy events_read on public.events
  for select to anon using (group_id = (select hangout_private.request_group_id()));

create policy events_create on public.events
  for insert to anon with check (
    group_id = (select hangout_private.request_group_id())
    and (select hangout_private.can_edit_current_group())
    and (select hangout_private.lock_active_group())
  );

create policy events_edit on public.events
  for update to anon
  using (
    group_id = (select hangout_private.request_group_id())
    and (select hangout_private.can_edit_current_group())
    and (select hangout_private.lock_active_group())
  )
  with check (group_id = (select hangout_private.request_group_id()));

create policy events_remove on public.events
  for delete to anon using (
    group_id = (select hangout_private.request_group_id())
    and (select hangout_private.can_edit_current_group())
    and (select hangout_private.lock_active_group())
  );

create policy rsvp_read on public.rsvps
  for select to anon using (
    event_id in (
      select id from public.events where group_id = (select hangout_private.request_group_id())
    )
    and member_id in (
      select id from public.members where group_id = (select hangout_private.request_group_id())
    )
  );

create policy rsvp_add on public.rsvps
  for insert to anon with check (
    event_id in (
      select id from public.events where group_id = (select hangout_private.request_group_id())
    )
    and hangout_private.lock_owned_member(member_id)
  );

create policy rsvp_change on public.rsvps
  for update to anon
  using (
    event_id in (
      select id from public.events where group_id = (select hangout_private.request_group_id())
    )
    and hangout_private.lock_owned_member(member_id)
  )
  with check (
    event_id in (
      select id from public.events where group_id = (select hangout_private.request_group_id())
    )
    and hangout_private.lock_owned_member(member_id)
  );

create or replace function public.load_group(p_group_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'group', to_jsonb(g),
    'members', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.name, m.id)
      from public.members m
      where m.group_id = g.id
    ), '[]'::jsonb),
    'availability', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.date, a.start_time, a.end_time, a.member_id)
      from public.availability a
      join public.members m on m.id = a.member_id
      where m.group_id = g.id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.date, e.start_time, e.id)
      from public.events e
      where e.group_id = g.id
    ), '[]'::jsonb),
    'rsvps', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.event_id, r.member_id)
      from public.rsvps r
      join public.events e on e.id = r.event_id
      where e.group_id = g.id
    ), '[]'::jsonb)
  )
  from public.groups g
  where g.id = p_group_id and p_group_id = (select hangout_private.request_group_id());
$$;

create or replace function public.replace_availability(
  p_member_id uuid,
  p_dates date[],
  p_ranges jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not hangout_private.lock_owned_member(p_member_id) then
    raise exception 'member_write_not_allowed' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_member_id::text, 0));

  delete from public.availability
  where member_id = p_member_id and date = any (p_dates);

  insert into public.availability (member_id, date, start_time, end_time, status)
  select distinct p_member_id, days.day, spans.start_time, spans.end_time, spans.status
  from unnest(p_dates) as days(day)
  cross join jsonb_to_recordset(p_ranges) as spans(start_time text, end_time text, status text);
end;
$$;

revoke all on all functions in schema hangout_private from public, anon, authenticated;
grant execute on function hangout_private.request_group_id(), hangout_private.current_profile_id(),
  hangout_private.register_profile(uuid, text), hangout_private.lock_active_group(),
  hangout_private.lock_owned_member(uuid), hangout_private.can_edit_current_group() to anon;

revoke all on function public.load_group(uuid), public.replace_availability(uuid, date[], jsonb),
  public.register_profile(uuid, text), public.recover_profile(), public.set_group_archived(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.load_group(uuid), public.replace_availability(uuid, date[], jsonb),
  public.register_profile(uuid, text), public.recover_profile(), public.set_group_archived(uuid, boolean)
  to anon;

commit;

begin;

create table hangout_private.planner_members (
  member_id uuid primary key references public.members on delete cascade,
  free_until timestamptz,
  recap boolean not null default false,
  private_schedule boolean not null default false,
  feed_hash bytea unique
);
create table hangout_private.planner_groups (
  group_id uuid primary key references public.groups on delete cascade,
  theme text not null check (theme in ('plum','jade','blue','rose','clay'))
);

create table hangout_private.planner_passes (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid references public.profiles on delete cascade,
  trip_group_id uuid references public.groups on delete cascade,
  expires_at timestamptz not null,
  check (num_nonnulls(sponsor_id, trip_group_id) = 1)
);
create index planner_pass_sponsor on hangout_private.planner_passes(sponsor_id, expires_at);
create index planner_pass_trip on hangout_private.planner_passes(trip_group_id, expires_at);
create table hangout_private.planner_policy (
  singleton boolean primary key default true check(singleton),
  pilot boolean not null default true
);
insert into hangout_private.planner_policy default values;

create table hangout_private.planner_items (
  id uuid primary key,
  group_id uuid not null references public.groups on delete cascade,
  owner_id uuid not null references public.members on delete cascade,
  kind text not null check (kind in ('place','goal','poll','match','expense','memory','trip','series')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  details jsonb not null default '{}',
  created_at timestamptz not null default now(),
  done_at timestamptz,
  event_id uuid references public.events on delete cascade
);
create index planner_items_group on hangout_private.planner_items(group_id, created_at desc);
create index planner_items_owner on hangout_private.planner_items(owner_id);
create index planner_items_event on hangout_private.planner_items(event_id) where event_id is not null;
create table hangout_private.planner_photos (
  item_id uuid primary key references hangout_private.planner_items on delete cascade,
  jpeg bytea not null check (octet_length(jpeg) between 4 and 150000
    and substring(jpeg from 1 for 3) = decode('ffd8ff','hex'))
);
create table hangout_private.planner_ballots (
  item_id uuid not null references hangout_private.planner_items on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  choices integer[] not null,
  primary key (item_id, member_id)
);
create index planner_ballots_member on hangout_private.planner_ballots(member_id);

alter table hangout_private.planner_members enable row level security;
alter table hangout_private.planner_groups enable row level security;
alter table hangout_private.planner_passes enable row level security;
alter table hangout_private.planner_policy enable row level security;
alter table hangout_private.planner_items enable row level security;
alter table hangout_private.planner_ballots enable row level security;
alter table hangout_private.planner_photos enable row level security;

revoke all on table hangout_private.planner_members, hangout_private.planner_groups,
  hangout_private.planner_passes, hangout_private.planner_policy, hangout_private.planner_items,
  hangout_private.planner_ballots, hangout_private.planner_photos from public, anon, authenticated;

create function hangout_private.access_level(gid uuid) returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when (select pilot from hangout_private.planner_policy) then 'pilot'
    when exists (select 1 from hangout_private.planner_passes p join public.members m on m.profile_id = p.sponsor_id
      where m.group_id = gid and p.expires_at > now()) then 'plus'
    when exists (select 1 from hangout_private.planner_passes where trip_group_id = gid and expires_at > now()) then 'trip'
    else 'free' end;
$$;

create function hangout_private.visible_members()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.members m
  left join hangout_private.planner_members p on p.member_id = m.id
  where m.group_id = (select hangout_private.request_group_id()) and (
    p.private_schedule is not true or exists (
      select 1 from public.members me where me.group_id = (select hangout_private.request_group_id())
      and me.profile_id = (select hangout_private.current_profile_id())
    )
  );
$$;
alter policy availability_read on public.availability using (
  member_id in (select hangout_private.visible_members())
);

create function hangout_private.planner_board(gid uuid, me uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with polls as (
    select i.id, count(b.member_id)::integer as voters,
      (array_agg(to_jsonb(b.choices)) filter (where b.member_id = me))[1] as mine
    from hangout_private.planner_items i left join hangout_private.planner_ballots b on b.item_id=i.id
    where i.group_id=gid and i.kind in ('match','poll') group by i.id
  ), tally as (
    select b.item_id, n, count(*) as votes from hangout_private.planner_ballots b
    join polls on polls.id = b.item_id cross join lateral unnest(b.choices) n group by b.item_id, n
  )
  select jsonb_build_object(
    'level', hangout_private.access_level(gid),
    'theme', coalesce((select theme from hangout_private.planner_groups where group_id=gid), 'plum'),
    'feed', coalesce((select feed_hash is not null from hangout_private.planner_members where member_id=me), false),
    'private_schedule', coalesce((select private_schedule from hangout_private.planner_members where member_id=me), false),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'recap', p.recap,
        'free_until', case when p.free_until > now() then p.free_until end) order by m.id)
      from public.members m join hangout_private.planner_members p on p.member_id=m.id
      where m.group_id=gid and (p.free_until>now() or p.recap)), '[]'),
    'items', coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object(
      'photo', ph.item_id is not null, 'mine', p.mine, 'voters', coalesce(p.voters,0),
      'counts', case when p.id is null then '[]'::jsonb else (
        select jsonb_agg(case when i.kind='poll' then coalesce(t.votes,0)
          when p.mine is not null and p.voters>=2 and t.votes=p.voters then 1 else 0 end order by idx)
        from generate_series(0,jsonb_array_length(i.details->'options')-1) idx
        left join tally t on t.item_id=i.id and t.n=idx) end
      ) order by i.created_at desc,i.id)
      from hangout_private.planner_items i
      left join polls p on p.id=i.id
      left join hangout_private.planner_photos ph on ph.item_id=i.id
      where i.group_id=gid), '[]')
  );
$$;

create function hangout_private.group_tools(p_action text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid := hangout_private.request_group_id();
  profile uuid := hangout_private.current_profile_id();
  me uuid;
  target uuid := (p_data->>'id')::uuid;
  item hangout_private.planner_items%rowtype;
  feature text := p_data->>'kind';
  title_text text := btrim(p_data->>'title');
  info jsonb := '{}';
  event_key uuid;
  n int;
  paid boolean;
  tier text;
  ballot int[];
  ids uuid[];
begin
  if gid is null or profile is null then raise insufficient_privilege; end if;
  if p_action is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>230000 then
    raise exception 'invalid_request' using errcode='22023';
  end if;
  select id into me from public.members where group_id=gid and profile_id=profile;
  if me is null then raise insufficient_privilege; end if;

  if p_action='read' then return hangout_private.planner_board(gid,me); end if;
  if p_action='photo' then
    return (select jsonb_build_object('jpeg',replace(encode(ph.jpeg,'base64'),E'\n',''))
      from hangout_private.planner_photos ph join hangout_private.planner_items i on i.id=ph.item_id
      where i.group_id=gid and i.id=target);
  end if;
  if p_action in ('privacy','stop','revoke') then
    perform 1 from public.groups where id=gid for share;
  elsif not hangout_private.lock_active_group() then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
  perform 1 from public.members where id=me and group_id=gid and profile_id=profile for share;
  if not found then raise insufficient_privilege; end if;
  tier := hangout_private.access_level(gid);
  paid := tier in ('pilot','plus');
  if p_action in ('free','stop','privacy','feed','revoke') then
    insert into hangout_private.planner_members(member_id) values(me) on conflict do nothing;
    if p_action='free' then
      n := (p_data->>'minutes')::int;
      if n is null or n not in (30,60,120,180) then raise exception 'invalid_duration' using errcode='22023'; end if;
      update hangout_private.planner_members set free_until=statement_timestamp()+make_interval(mins=>n) where member_id=me;
    elsif p_action='stop' then
      update hangout_private.planner_members set free_until=null where member_id=me;
    elsif p_action='privacy' then
      update hangout_private.planner_members set
        private_schedule=coalesce((p_data->>'private_schedule')::boolean,private_schedule),
        recap=coalesce((p_data->>'recap')::boolean,recap) where member_id=me;
    elsif p_action='feed' then
      if not paid or coalesce(p_data->>'token','') !~ '^[0-9a-f]{64}$' then raise insufficient_privilege; end if;
      update hangout_private.planner_members set feed_hash=sha256(decode(p_data->>'token','hex')) where member_id=me;
    else
      update hangout_private.planner_members set feed_hash=null where member_id=me;
    end if;
  elsif p_action='theme' then
    if not paid and (p_data->>'theme') not in ('plum','jade') then raise insufficient_privilege; end if;
    insert into hangout_private.planner_groups values(gid,p_data->>'theme')
      on conflict(group_id) do update set theme=excluded.theme;
  elsif p_action in ('vote','done','remove') then
    select * into item from hangout_private.planner_items where group_id=gid and id=target for update;
    if not found then raise insufficient_privilege; end if;
    if p_action='remove' then
      if item.owner_id<>me then raise insufficient_privilege; end if;
      delete from hangout_private.planner_items where id=target;
    elsif p_action='done' then
      if item.kind not in ('goal','place') and (item.kind not in ('poll','match') or item.owner_id<>me) then
        raise insufficient_privilege;
      end if;
      update hangout_private.planner_items set done_at=case when (p_data->>'done')::boolean then coalesce(done_at,now()) end
        where id=target;
    else
      if item.kind not in ('poll','match') or item.done_at is not null then raise insufficient_privilege; end if;
      if jsonb_typeof(p_data->'choices') is distinct from 'array' or jsonb_array_length(p_data->'choices')>10 then
        raise exception 'invalid_choices' using errcode='22023';
      end if;
      ballot := array(select distinct x::int from jsonb_array_elements_text(p_data->'choices') x order by 1);
      if (item.kind='poll' and cardinality(ballot)<>1) or exists (select from unnest(ballot) c
        where c is null or c<0 or c>=jsonb_array_length(item.details->'options')) then
        raise exception 'invalid_choices' using errcode='22023';
      end if;
      insert into hangout_private.planner_ballots values(target,me,ballot)
        on conflict(item_id,member_id) do update set choices=excluded.choices;
    end if;
  elsif p_action='add' then
    if target is null or title_text is null or char_length(title_text) not between 1 and 120 then
      raise exception 'invalid_item' using errcode='22023';
    end if;
    if exists (select from hangout_private.planner_items where id=target and group_id=gid and owner_id=me and kind=feature) then
      return hangout_private.planner_board(gid,me);
    end if;
    if (select count(*) from hangout_private.planner_items where group_id=gid)>=500 then
      raise exception 'board_full' using errcode='54000';
    end if;
    if feature in ('match','poll') then
      if jsonb_typeof(p_data->'options') is distinct from 'array' or jsonb_array_length(p_data->'options') not between 2 and 10
        or exists(select from jsonb_array_elements(p_data->'options') x where jsonb_typeof(x)<>'string')
        or exists(select from jsonb_array_elements_text(p_data->'options') x where char_length(btrim(x)) not between 1 and 80)
        or (select count(distinct lower(btrim(x))) from jsonb_array_elements_text(p_data->'options') x)<>jsonb_array_length(p_data->'options')
      then raise exception 'invalid_options' using errcode='22023'; end if;
      info:=jsonb_build_object('options',p_data->'options');
    elsif feature='place' then
      n := (p_data->>'cost')::int;
      if n is null or n not between 0 and 2 or char_length(coalesce(p_data->>'map',''))>1024
        or (p_data->>'map' is not null and p_data->>'map' !~* '^https?://[^/@[:space:]\\]+(/[^[:space:]\\]*)?$') then
        raise exception 'invalid_place' using errcode='22023';
      end if;
      info:=jsonb_build_object('cost',n,'map',p_data->>'map');
    elsif feature='expense' then
      if tier='free' then raise insufficient_privilege; end if;
      if coalesce(p_data->>'currency','') not in ('VND','USD') or coalesce(p_data->>'amount','') !~ '^[1-9][0-9]{0,11}$'
        or jsonb_typeof(p_data->'people') is distinct from 'array' or jsonb_array_length(p_data->'people') not between 1 and 100 then
        raise exception 'invalid_expense' using errcode='22023';
      end if;
      ids:=array(select distinct x::uuid from jsonb_array_elements_text(p_data->'people') x order by 1);
      if cardinality(ids)<>(select count(*) from public.members where id=any(ids) and group_id=gid) then raise insufficient_privilege; end if;
      info:=jsonb_build_object('currency',p_data->>'currency','amount',(p_data->>'amount')::bigint,'people',ids);
    elsif feature='memory' then
      select id into event_key from public.events where group_id=gid and id=(p_data->>'event_id')::uuid and date<=current_date+1 for share;
      if not found then raise insufficient_privilege; end if;
      if (select count(*) from hangout_private.planner_items where group_id=gid and kind='memory')>=
        (case when paid then 100 else 10 end) then raise exception 'memory_limit' using errcode='54000'; end if;
    elsif feature in ('trip','series') then
      if (feature='series' and not paid) or tier='free' then raise insufficient_privilege; end if;
      if jsonb_typeof(p_data->'events') is distinct from 'array' or jsonb_array_length(p_data->'events') not between 2 and 21 then
        raise exception 'invalid_itinerary' using errcode='22023';
      end if;
      with inserted as (
        insert into public.events(id,group_id,title,date,start_time,end_time,location,map_link,notes)
        select e.id,gid,btrim(e.title),e.date,e.start_time,e.end_time,coalesce(e.location,''),e.map_link,coalesce(e.notes,'')
        from jsonb_to_recordset(p_data->'events') e(id uuid,title text,date date,start_time text,end_time text,location text,map_link text,notes text)
        where char_length(e.title)<=120 and char_length(coalesce(e.notes,''))<=2000 and char_length(coalesce(e.location,''))<=250
          and char_length(coalesce(e.map_link,''))<=1024 and e.date between date '0001-01-01' and date '9999-12-31'
        returning id,date,start_time
      ) select array_agg(id order by date,start_time) into ids from inserted;
      if cardinality(ids) is distinct from jsonb_array_length(p_data->'events') then
        raise exception 'invalid_itinerary' using errcode='22023';
      end if;
      info:=jsonb_build_object('event_ids',ids);
    elsif feature is distinct from 'goal' then
      raise exception 'invalid_kind' using errcode='22023';
    end if;
    insert into hangout_private.planner_items(id,group_id,owner_id,kind,title,details,event_id)
      values(target,gid,me,feature,title_text,info,event_key);
    if feature='memory' and p_data->>'jpeg' is not null then
      insert into hangout_private.planner_photos values(target,decode(p_data->>'jpeg','base64'));
    end if;
  else
    raise exception 'unknown_action' using errcode='22023';
  end if;
  return hangout_private.planner_board(gid,me);
end;
$$;

create function public.group_tools(p_action text, p_data jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select hangout_private.group_tools(p_action,p_data);
$$;

create function hangout_private.delete_profile(p_username text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := hangout_private.current_profile_id();
begin
  perform 1 from public.profiles where id=actor and username=p_username for update;
  if not found then raise insufficient_privilege; end if;
  update public.groups set creator_profile_id=null where creator_profile_id=actor;
  delete from public.members where profile_id=actor;
  delete from public.profiles where id=actor;
  return true;
end;
$$;
create function public.delete_profile(p_username text) returns boolean
language sql security invoker set search_path = '' as $$
  select hangout_private.delete_profile(p_username);
$$;

create domain public."*/*" as bytea;
create function hangout_private.ical_text(s text) returns text
language sql immutable strict set search_path = '' as $$
  select regexp_replace(replace(replace(replace(regexp_replace(replace(left(s,500),E'\\',E'\\\\'),
    E'[\\r\\n]+',E'\\\\n','g'),';',E'\\;'),',',E'\\,'),chr(9),' '),
    '(.{15})(?=.)',E'\\1\r\n ','g');
$$;

create function hangout_private.planner_calendar(access text) returns bytea
language plpgsql stable security definer set search_path = '' as $$
declare
  gid uuid;
  who uuid;
  lines text;
  crlf constant text := E'\r\n';
begin
  if access is null or access !~ '^[0-9a-f]{64}$' then raise insufficient_privilege; end if;
  select m.group_id,m.id into gid,who from hangout_private.planner_members p
    join public.members m on m.id=p.member_id join public.groups g on g.id=m.group_id
    where p.feed_hash=sha256(decode(access,'hex')) and g.archived_at is null;
  if who is null or hangout_private.access_level(gid) not in ('pilot','plus') then raise insufficient_privilege; end if;
  perform set_config('response.headers','[{"Content-Type":"text/calendar; charset=utf-8"},{"Cache-Control":"no-store"},{"Content-Disposition":"inline; filename=hangouts.ics"}]',true);
  select string_agg(concat_ws(crlf,
    'BEGIN:VEVENT','UID:'||e.id||'@hangout-planner',
    'DTSTAMP:'||to_char(now() at time zone 'UTC','YYYYMMDD"T"HH24MISS"Z"'),
    'DTSTART:'||to_char(e.date+e.start_time::time,'YYYYMMDD"T"HH24MISS'),
    'DTEND:'||to_char(case when e.end_time is null then e.date+e.start_time::time+interval '1 hour'
      when e.end_time='24:00' then e.date+interval '1 day' else e.date+e.end_time::time end,'YYYYMMDD"T"HH24MISS'),
    'SUMMARY:'||hangout_private.ical_text(e.title),'LOCATION:'||hangout_private.ical_text(e.location),'END:VEVENT'
  ),crlf order by e.date,e.start_time,e.id) into lines
  from public.events e join public.rsvps r on r.event_id=e.id
  where e.group_id=gid and r.member_id=who and r.response='going';
  return convert_to(concat_ws(crlf,'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Hangout Planner//Events//EN',
    'CALSCALE:GREGORIAN',lines,'END:VCALENDAR',''),'UTF8');
end;
$$;
create function public.planner_calendar(access text) returns public."*/*"
language sql stable security invoker set search_path = '' as $$
  select hangout_private.planner_calendar(access)::public."*/*";
$$;

revoke all on function hangout_private.access_level(uuid), hangout_private.visible_members(),
  hangout_private.planner_board(uuid,uuid), hangout_private.group_tools(text,jsonb),
  hangout_private.ical_text(text), hangout_private.planner_calendar(text), hangout_private.delete_profile(text),
  public.group_tools(text,jsonb), public.planner_calendar(text), public.delete_profile(text)
  from public, anon, authenticated;
grant execute on function hangout_private.visible_members(), hangout_private.group_tools(text,jsonb),
  hangout_private.delete_profile(text), hangout_private.planner_calendar(text),
  public.group_tools(text,jsonb), public.planner_calendar(text), public.delete_profile(text) to anon;
notify pgrst, 'reload schema';
commit;

begin;

create table hangout_private.feedback (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  id uuid not null,
  category text not null check (category in ('praise','problem','idea','bug')),
  message text not null check (char_length(message) between 1 and 1500 and message ~ '[^[:space:]]'),
  created_at timestamptz not null default now(),
  primary key (profile_id, id)
);

create index feedback_by_profile_time on hangout_private.feedback (profile_id, created_at desc);
alter table hangout_private.feedback enable row level security;
revoke all on hangout_private.feedback from public, anon, authenticated;

create function hangout_private.submit_feedback(p_id uuid, p_category text, p_message text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := hangout_private.current_profile_id();
begin
  perform 1 from public.profiles where id = actor for update;
  if not found then raise insufficient_privilege; end if;

  if exists (select 1 from hangout_private.feedback where profile_id = actor and id = p_id) then
    return true;
  end if;
  if (select count(*) from hangout_private.feedback
      where profile_id = actor and created_at > now() - interval '1 hour') >= 5 then
    return false;
  end if;

  insert into hangout_private.feedback (profile_id, id, category, message)
    values (actor, p_id, p_category, btrim(p_message));
  return true;
end;
$$;

create function public.submit_feedback(p_id uuid, p_category text, p_message text)
returns boolean language sql security invoker set search_path = '' as $$
  select hangout_private.submit_feedback(p_id, p_category, p_message);
$$;

revoke all on function hangout_private.submit_feedback(uuid,text,text), public.submit_feedback(uuid,text,text)
  from public, anon, authenticated;
grant execute on function hangout_private.submit_feedback(uuid,text,text), public.submit_feedback(uuid,text,text) to anon;
notify pgrst, 'reload schema';

commit;
