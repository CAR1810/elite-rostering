-- Incident reports written by officers on site. They can name members of the public, so only the
-- officer who wrote a report and the managers can read it. Nobody can change or delete what was reported.
create table public.incidents (
  id            uuid primary key default gen_random_uuid(),
  ref           integer generated always as identity unique,
  shift_id      uuid not null references public.shifts(id) on delete restrict,
  reporter_id   uuid not null references public.profiles(id) on delete restrict,
  kind          text not null check (length(kind) between 1 and 60),
  occurred_at   timestamptz not null,
  location      text check (length(location) <= 300),
  description   text not null check (length(btrim(description)) between 1 and 8000),
  people        text check (length(people) <= 4000),
  action_taken  text check (length(action_taken) <= 4000),
  services      text[] not null default '{}' check (services <@ array['Police','Ambulance','Fire']),
  services_ref  text check (length(services_ref) <= 200),
  photo_paths   text[] not null default '{}' check (cardinality(photo_paths) <= 3),
  created_at    timestamptz not null default now(),
  manager_notes text,
  reviewed_at   timestamptz,
  reviewed_by   uuid references public.profiles(id)
);
create index incidents_created_idx on public.incidents (created_at desc);
create index incidents_reporter_idx on public.incidents (reporter_id);
create index incidents_shift_idx on public.incidents (shift_id);

alter table public.incidents enable row level security;
create policy incidents_mgr_read on public.incidents for select
  using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy incidents_mgr_review on public.incidents for update
  using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy incidents_self_read on public.incidents for select using (reporter_id = private.my_profile_id());
-- From 1 hour before a shift you're booked on until 7 days after it ends.
create policy incidents_self_report on public.incidents for insert with check (
  reporter_id = private.my_profile_id()
  and occurred_at <= now() + interval '5 minutes'
  and exists (
    select 1 from public.shift_applications a join public.shifts s on s.id = a.shift_id
    where a.shift_id = incidents.shift_id and a.profile_id = private.my_profile_id()
      and a.status = 'confirmed' and a.response <> 'declined' and s.status <> 'cancelled'
      and now() between s.starts_at - interval '1 hour' and s.ends_at + interval '7 days'
  )
);

-- Column rights: officers write the report, managers only the review.
revoke all on public.incidents from anon, authenticated;
grant select on public.incidents to authenticated;
grant insert (id, shift_id, reporter_id, kind, occurred_at, location, description, people, action_taken, services, services_ref, photo_paths)
  on public.incidents to authenticated;
grant update (manager_notes, reviewed_at, reviewed_by) on public.incidents to authenticated;

create trigger audit_incidents after update on public.incidents for each row execute function private.audit();
