begin;

create table public.groups (
  id uuid primary key,
  name text not null check (btrim(name) <> '')
);

create table public.members (
  id uuid primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$')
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

alter table public.groups enable row level security;
alter table public.members enable row level security;
alter table public.availability enable row level security;
alter table public.events enable row level security;
alter table public.rsvps enable row level security;

revoke all on table public.groups, public.members, public.availability, public.events, public.rsvps
  from public, anon, authenticated;
grant usage on schema public to anon;
grant select, insert on table public.groups, public.members to anon;
grant select, insert, delete on table public.availability to anon;
grant select, insert, update, delete on table public.events to anon;
grant select, insert, update on table public.rsvps to anon;

create policy group_invite_scope on public.groups
  for all to anon
  using (id = (select hangout_private.request_group_id()))
  with check (id = (select hangout_private.request_group_id()));

create policy member_invite_scope on public.members
  for all to anon
  using (group_id = (select hangout_private.request_group_id()))
  with check (group_id = (select hangout_private.request_group_id()));

create policy availability_invite_scope on public.availability
  for all to anon
  using (member_id in (
    select id from public.members
    where group_id = (select hangout_private.request_group_id())
  ))
  with check (member_id in (
    select id from public.members
    where group_id = (select hangout_private.request_group_id())
  ));

create policy event_invite_scope on public.events
  for all to anon
  using (group_id = (select hangout_private.request_group_id()))
  with check (group_id = (select hangout_private.request_group_id()));

create policy rsvp_invite_scope on public.rsvps
  for all to anon
  using (
    event_id in (
      select id from public.events
      where group_id = (select hangout_private.request_group_id())
    )
    and member_id in (
      select id from public.members
      where group_id = (select hangout_private.request_group_id())
    )
  )
  with check (
    event_id in (
      select id from public.events
      where group_id = (select hangout_private.request_group_id())
    )
    and member_id in (
      select id from public.members
      where group_id = (select hangout_private.request_group_id())
    )
  );

-- One snapshot for the group and its related rows, including long availability histories.
create function public.load_group(p_group_id uuid)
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
  where g.id = p_group_id;
$$;

-- Clear and replace the selected dates together. Concurrent saves for one member
-- wait on the same transaction lock, so ranges cannot be partially replaced.
create function public.replace_availability(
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
  if not exists (select 1 from public.members where id = p_member_id) then
    raise exception 'Member is outside the current group' using errcode = '42501';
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

revoke all on function public.load_group(uuid), public.replace_availability(uuid, date[], jsonb)
  from public, anon, authenticated;
grant execute on function public.load_group(uuid), public.replace_availability(uuid, date[], jsonb)
  to anon;

commit;
