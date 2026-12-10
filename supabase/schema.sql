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

-- The random group ID in the invite link is the group's access credential.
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

-- Profile proofs are sent only with the relevant request and stored as hashes.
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

-- A shared lock serializes writes with archiving, including writes from older tabs.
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

-- Group lock first, then member lock, to serialize with both archiving and claims.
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
