-- Stage 3: manual assignment with override, clock in/out with GPS and stamped photo, alerts.

-- Manual assignment
alter table public.shift_applications add column assigned_manually boolean not null default false;
alter table public.shift_applications add column override_reason text;

-- Why a person can't normally be booked on a shift (empty = eligible)
create or replace function public.eligibility_issues(p_shift uuid, p_profile uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  s record; issues text[] := '{}';
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then raise exception 'Not allowed'; end if;
  select sh.*, pos.requires_sia, pos.sia_licence_type, pos.name as position_name into s
    from public.shifts sh join public.positions pos on pos.id = sh.position_id where sh.id = p_shift;
  if not exists (select 1 from public.profiles where id = p_profile and active) then issues := issues || 'Not an active staff member'::text; end if;
  if not exists (select 1 from public.profile_positions where profile_id = p_profile and position_id = s.position_id) then
    issues := issues || ('Not set up to work as ' || s.position_name); end if;
  if not exists (select 1 from public.vetting_files where profile_id = p_profile and status in ('complete','conditional')) then
    issues := issues || 'BS 7858 screening not complete'::text; end if;
  if s.requires_sia and not exists (
      select 1 from public.sia_licences l where l.profile_id = p_profile and l.verified_on is not null
        and l.licence_type = s.sia_licence_type and l.expires_on >= (s.ends_at at time zone 'Europe/London')::date) then
    issues := issues || ('No valid, checked ' || s.sia_licence_type || ' SIA licence'); end if;
  if exists (select 1 from public.availability a where a.profile_id = p_profile and a.available = false
      and a.day = (s.starts_at at time zone 'Europe/London')::date) then
    issues := issues || 'Marked as unavailable that day'::text; end if;
  if exists (select 1 from public.shift_applications sa join public.shifts o on o.id = sa.shift_id
      where sa.profile_id = p_profile and sa.status = 'confirmed' and o.id <> s.id and o.status <> 'cancelled'
        and o.starts_at < s.ends_at and o.ends_at > s.starts_at) then
    issues := issues || 'Already booked on an overlapping shift'::text; end if;
  return issues;
end;
$$;
revoke all on function public.eligibility_issues(uuid, uuid) from public, anon;
grant execute on function public.eligibility_issues(uuid, uuid) to authenticated;

-- Attendance
create table public.attendance (
  shift_id        uuid references public.shifts(id) on delete cascade,
  profile_id      uuid references public.profiles(id) on delete cascade,
  clock_in_at     timestamptz,
  clock_in_lat    double precision,
  clock_in_lng    double precision,
  clock_in_accuracy_m double precision,
  clock_in_distance_m integer,
  clock_in_photo_path text,
  clock_out_at    timestamptz,
  clock_out_lat   double precision,
  clock_out_lng   double precision,
  clock_out_accuracy_m double precision,
  clock_out_distance_m integer,
  clock_out_photo_path text,
  manager_note    text,
  primary key (shift_id, profile_id)
);
alter table public.attendance enable row level security;
create policy att_mgr on public.attendance for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy att_self on public.attendance for select using (profile_id = private.my_profile_id());

-- Distance in metres between two points
create or replace function private.metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns integer language sql immutable as $$
  select round(6371000 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))::integer;
$$;

-- Officers clock in/out only through this: server time, confirmed shift, time window, within the site radius.
create or replace function public.clock(p_shift uuid, p_action text, p_lat double precision, p_lng double precision,
                                        p_accuracy double precision, p_photo text)
returns json language plpgsql security definer set search_path = public as $$
declare
  me uuid := private.my_profile_id();
  s record; d integer; a record;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if p_photo is null or split_part(p_photo, '/', 1) <> me::text then raise exception 'A photo is needed'; end if;
  select sh.*, si.latitude, si.longitude, si.clock_radius_m, si.name as site_name into s
    from public.shifts sh join public.sites si on si.id = sh.site_id where sh.id = p_shift;
  if not exists (select 1 from public.shift_applications where shift_id = p_shift and profile_id = me and status = 'confirmed')
     or s.status = 'cancelled' then raise exception 'You are not booked on this shift'; end if;
  if s.latitude is null then raise exception 'This site has no location set. Call the office.'; end if;
  d := private.metres_between(p_lat, p_lng, s.latitude, s.longitude);
  if d > s.clock_radius_m + least(coalesce(p_accuracy, 0), 100) then
    raise exception 'You are % metres from % . You need to be on site to clock %.', d, s.site_name, p_action;
  end if;
  select * into a from public.attendance where shift_id = p_shift and profile_id = me;
  if p_action = 'in' then
    if now() < s.starts_at - interval '30 minutes' then raise exception 'You can clock in from 30 minutes before the shift starts'; end if;
    if now() > s.ends_at then raise exception 'This shift has ended'; end if;
    if a.clock_in_at is not null then raise exception 'You have already clocked in'; end if;
    insert into public.attendance (shift_id, profile_id, clock_in_at, clock_in_lat, clock_in_lng, clock_in_accuracy_m, clock_in_distance_m, clock_in_photo_path)
    values (p_shift, me, now(), p_lat, p_lng, p_accuracy, d, p_photo)
    on conflict (shift_id, profile_id) do update set clock_in_at = now(), clock_in_lat = p_lat, clock_in_lng = p_lng,
      clock_in_accuracy_m = p_accuracy, clock_in_distance_m = d, clock_in_photo_path = p_photo;
  elsif p_action = 'out' then
    if a.clock_in_at is null then raise exception 'Clock in first'; end if;
    if a.clock_out_at is not null then raise exception 'You have already clocked out'; end if;
    if now() > s.ends_at + interval '4 hours' then raise exception 'Too late to clock out. Call the office.'; end if;
    update public.attendance set clock_out_at = now(), clock_out_lat = p_lat, clock_out_lng = p_lng,
      clock_out_accuracy_m = p_accuracy, clock_out_distance_m = d, clock_out_photo_path = p_photo
    where shift_id = p_shift and profile_id = me;
  else
    raise exception 'Unknown action';
  end if;
  return json_build_object('ok', true, 'distance_m', d, 'at', now());
end;
$$;
revoke all on function public.clock(uuid, text, double precision, double precision, double precision, text) from public, anon;
grant execute on function public.clock(uuid, text, double precision, double precision, double precision, text) to authenticated;

-- Alerts already sent (so each is sent once)
create table private.alerts_sent (
  key     text primary key,
  sent_at timestamptz not null default now()
);

-- Scheduled checks every 5 minutes call the cron-alerts function
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Applied separately (contains a secret, not committed):
--   insert into private.settings (key, value) values ('cron_secret', '<random>');
--   select cron.schedule('alerts-every-5-min', '*/5 * * * *', $$ select net.http_post(
--     url := 'https://tbxiuxwillzpiaeijxke.supabase.co/functions/v1/cron-alerts',
--     headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from private.settings where key='cron_secret')),
--     body := '{}'::jsonb, timeout_milliseconds := 30000); $$);
