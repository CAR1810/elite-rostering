-- Stage 2: shifts, offers, applications, availability and push subscriptions.

create type shift_status as enum ('open', 'filled', 'cancelled');
create type application_status as enum ('applied', 'confirmed', 'declined', 'withdrawn');

create table public.shifts (
  id              uuid primary key default gen_random_uuid(),
  site_id         uuid not null references public.sites(id) on delete restrict,
  position_id     uuid not null references public.positions(id),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null check (ends_at > starts_at),
  officers_needed integer not null default 1 check (officers_needed > 0),
  hourly_rate     numeric(6,2),
  notes           text,
  status          shift_status not null default 'open',
  created_by      uuid references public.profiles(id),
  created_at      timestamptz not null default now()
);
create index shifts_starts_idx on public.shifts (starts_at);

-- Who was sent the offer
create table public.shift_offers (
  shift_id    uuid references public.shifts(id) on delete cascade,
  profile_id  uuid references public.profiles(id) on delete cascade,
  sent_at     timestamptz not null default now(),
  primary key (shift_id, profile_id)
);

create table public.shift_applications (
  shift_id    uuid references public.shifts(id) on delete cascade,
  profile_id  uuid references public.profiles(id) on delete cascade,
  status      application_status not null default 'applied',
  applied_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid references public.profiles(id),
  primary key (shift_id, profile_id)
);

create table public.availability (
  profile_id  uuid references public.profiles(id) on delete cascade,
  day         date not null,
  available   boolean not null default false,
  note        text,
  primary key (profile_id, day)
);

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);

alter table public.shifts             enable row level security;
alter table public.shift_offers       enable row level security;
alter table public.shift_applications enable row level security;
alter table public.availability       enable row level security;
alter table public.push_subscriptions enable row level security;

-- Managers: everything
create policy shifts_mgr on public.shifts for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy offers_mgr on public.shift_offers for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy apps_mgr on public.shift_applications for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy avail_mgr on public.availability for select using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy push_mgr_read on public.push_subscriptions for select using (private.current_role_is(array['admin','manager']::public.app_role[]));

-- Officers: shifts they were offered or applied for
create or replace function private.offered_to_me(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shift_offers where shift_id = s and profile_id = private.my_profile_id())
      or exists (select 1 from public.shift_applications where shift_id = s and profile_id = private.my_profile_id());
$$;
revoke all on function private.offered_to_me(uuid) from public, anon;
grant execute on function private.offered_to_me(uuid) to authenticated;

create policy shifts_officer on public.shifts for select using (private.offered_to_me(id));
create policy offers_self on public.shift_offers for select using (profile_id = private.my_profile_id());

create policy sites_officer on public.sites for select using (
  exists (select 1 from public.shifts s where s.site_id = sites.id and private.offered_to_me(s.id))
);

create policy apps_self_read on public.shift_applications for select using (profile_id = private.my_profile_id());
-- An officer can apply only to an open shift they were offered
create policy apps_self_apply on public.shift_applications for insert with check (
  profile_id = private.my_profile_id()
  and status = 'applied'
  and exists (select 1 from public.shift_offers o where o.shift_id = shift_applications.shift_id and o.profile_id = private.my_profile_id())
  and exists (select 1 from public.shifts s where s.id = shift_applications.shift_id and s.status = 'open')
);
-- An officer can withdraw their own application (only to 'withdrawn' or back to 'applied')
create policy apps_self_withdraw on public.shift_applications for update
  using (profile_id = private.my_profile_id())
  with check (profile_id = private.my_profile_id() and status in ('applied', 'withdrawn'));

create policy avail_self on public.availability for all
  using (profile_id = private.my_profile_id())
  with check (profile_id = private.my_profile_id());

create policy push_self on public.push_subscriptions for all
  using (profile_id = private.my_profile_id())
  with check (profile_id = private.my_profile_id());

-- Officers who can be offered a shift: active, roles match, vetting complete or conditional,
-- valid verified SIA licence of the right type (if the role needs one), not unavailable that day,
-- and not already confirmed on an overlapping shift.
create or replace function public.eligible_officers(p_shift uuid)
returns table (profile_id uuid, first_name text, last_name text, has_push boolean)
language sql stable security definer set search_path = public as $$
  with s as (
    select sh.*, pos.requires_sia, pos.sia_licence_type
    from public.shifts sh join public.positions pos on pos.id = sh.position_id
    where sh.id = p_shift
  )
  select p.id, p.first_name, p.last_name,
         exists (select 1 from public.push_subscriptions ps where ps.profile_id = p.id)
  from public.profiles p, s
  where private.current_role_is(array['admin','manager']::public.app_role[])
    and p.active
    and exists (select 1 from public.profile_positions pp where pp.profile_id = p.id and pp.position_id = s.position_id)
    and exists (select 1 from public.vetting_files v where v.profile_id = p.id and v.status in ('complete', 'conditional'))
    and (not s.requires_sia or exists (
          select 1 from public.sia_licences l
          where l.profile_id = p.id and l.verified_on is not null
            and l.licence_type = s.sia_licence_type
            and l.expires_on >= (s.ends_at at time zone 'Europe/London')::date))
    and not exists (
          select 1 from public.availability a
          where a.profile_id = p.id and a.available = false
            and a.day = (s.starts_at at time zone 'Europe/London')::date)
    and not exists (
          select 1 from public.shift_applications sa join public.shifts o on o.id = sa.shift_id
          where sa.profile_id = p.id and sa.status = 'confirmed' and o.id <> s.id and o.status <> 'cancelled'
            and o.starts_at < s.ends_at and o.ends_at > s.starts_at)
  order by p.last_name, p.first_name;
$$;
revoke all on function public.eligible_officers(uuid) from public, anon;
grant execute on function public.eligible_officers(uuid) to authenticated;

-- Keep shift status in step with confirmations
create or replace function private.sync_shift_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  sid uuid := coalesce(new.shift_id, old.shift_id);
  confirmed int;
  needed int;
begin
  select count(*) into confirmed from public.shift_applications where shift_id = sid and status = 'confirmed';
  select officers_needed into needed from public.shifts where id = sid;
  update public.shifts set status = case when confirmed >= needed then 'filled' else 'open' end
   where id = sid and status <> 'cancelled';
  return null;
end;
$$;

create trigger on_application_change
  after insert or update or delete on public.shift_applications
  for each row execute function private.sync_shift_status();
