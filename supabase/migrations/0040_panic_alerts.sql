-- Panic button: an officer on (or arriving at, or leaving) a shift raises an alarm with the managers.
create table public.panic_alerts (
  id              uuid primary key default gen_random_uuid(),
  shift_id        uuid not null references public.shifts(id) on delete restrict,
  profile_id      uuid not null references public.profiles(id) on delete restrict,
  raised_at       timestamptz not null default now(),
  lat             double precision check (lat between -90 and 90),
  lng             double precision check (lng between -180 and 180),
  accuracy_m      integer check (accuracy_m >= 0),
  safe_at         timestamptz, -- the officer says they're safe; a manager still has to close it
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.profiles(id),
  closed_at       timestamptz,
  closed_by       uuid references public.profiles(id),
  outcome         text check (length(outcome) <= 2000),
  check (closed_at is null or length(btrim(outcome)) > 0)
);
-- One live alarm per officer, so pressing again or a retry after a lost reply can't raise two.
create unique index panic_alerts_live_idx on public.panic_alerts (profile_id) where safe_at is null and closed_at is null;
create index panic_alerts_open_idx on public.panic_alerts (raised_at) where closed_at is null;
create index panic_alerts_shift_idx on public.panic_alerts (shift_id);

alter table public.panic_alerts enable row level security;
create policy panic_alerts_mgr_read on public.panic_alerts for select using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy panic_alerts_mgr_handle on public.panic_alerts for update using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy panic_alerts_self on public.panic_alerts for select using (profile_id = private.my_profile_id());

-- Alarms are raised by the functions below. Managers can only record how one was handled, and nobody can delete one.
revoke all on public.panic_alerts from anon, authenticated;
grant select on public.panic_alerts to authenticated;
grant update (acknowledged_at, acknowledged_by, closed_at, closed_by, outcome) on public.panic_alerts to authenticated;
create trigger audit_panic_alerts after update of acknowledged_at, closed_at, outcome on public.panic_alerts
  for each row execute function private.audit();

-- From 1 hour before a shift until 4 hours after it, clocked in or not. Returns the live alarm if there already is one.
create or replace function public.raise_panic(p_shift uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id(); v uuid;
begin
  if not exists (
    select 1 from public.shift_applications a join public.shifts s on s.id = a.shift_id
     where a.shift_id = p_shift and a.profile_id = me and a.status = 'confirmed' and a.response <> 'declined' and s.status <> 'cancelled'
       and now() between s.starts_at - interval '1 hour' and s.ends_at + interval '4 hours'
  ) then raise exception 'The panic button only works around a shift you are booked on'; end if;
  insert into public.panic_alerts (shift_id, profile_id) values (p_shift, me) on conflict do nothing returning id into v;
  if v is null then
    select id into v from public.panic_alerts where profile_id = me and safe_at is null and closed_at is null;
  end if;
  perform private.run_alerts_now();
  return v;
end;
$$;

-- Where the officer is. Sent separately so the alarm never waits for GPS.
create or replace function public.panic_location(p_alert uuid, p_lat double precision, p_lng double precision, p_accuracy double precision)
returns void language sql security definer set search_path = public as $$
  update public.panic_alerts set lat = p_lat, lng = p_lng, accuracy_m = round(p_accuracy)
   where id = p_alert and profile_id = private.my_profile_id() and safe_at is null and closed_at is null;
$$;

create or replace function public.panic_safe(p_alert uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.panic_alerts set safe_at = now()
   where id = p_alert and profile_id = private.my_profile_id() and safe_at is null and closed_at is null;
  if found then perform private.run_alerts_now(); end if;
end;
$$;

revoke execute on function public.raise_panic(uuid), public.panic_location(uuid, double precision, double precision, double precision), public.panic_safe(uuid) from public, anon;
grant execute on function public.raise_panic(uuid), public.panic_location(uuid, double precision, double precision, double precision), public.panic_safe(uuid) to authenticated;

-- Sounds the alarm again every minute for the first hour until a manager answers (then every 5 minutes, with the usual run).
select cron.schedule('panic-repeat', '* * * * *', $$
  select private.run_alerts_now() where exists (
    select 1 from public.panic_alerts
     where acknowledged_at is null and safe_at is null and closed_at is null and raised_at > now() - interval '1 hour')
$$);
