-- Clock in/out that was saved on the phone while it had no signal and sent later.
-- clock_at() takes the time the photo was taken (p_taken_at). It is trusted only within limits:
-- never in the future, and no more than 6 hours old. Rows sent more than 2 minutes late are flagged
-- so managers can see the time came from the phone.

alter table public.attendance
  add column if not exists clock_in_sent_late  boolean not null default false,
  add column if not exists clock_out_sent_late boolean not null default false;

create or replace function public.clock_at(p_shift uuid, p_action text, p_lat double precision, p_lng double precision,
                                           p_accuracy double precision, p_photo text, p_taken_at timestamptz)
returns json language plpgsql security definer set search_path = public as $$
declare
  me uuid := private.my_profile_id();
  s record; d integer; a record;
  t timestamptz := least(coalesce(p_taken_at, now()), now());
  late boolean;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if t < now() - interval '6 hours' then
    raise exception 'This clock % was saved on your phone more than 6 hours ago, so it can''t be sent now. Call the office.', p_action;
  end if;
  late := now() - t > interval '2 minutes';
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
    if t < s.starts_at - interval '30 minutes' then raise exception 'You can clock in from 30 minutes before the shift starts'; end if;
    if t > s.ends_at then raise exception 'This shift has ended'; end if;
    if a.clock_in_at is not null then raise exception 'You have already clocked in'; end if;
    insert into public.attendance (shift_id, profile_id, clock_in_at, clock_in_lat, clock_in_lng, clock_in_accuracy_m, clock_in_distance_m, clock_in_photo_path, clock_in_sent_late)
    values (p_shift, me, t, p_lat, p_lng, p_accuracy, d, p_photo, late)
    on conflict (shift_id, profile_id) do update set clock_in_at = t, clock_in_lat = p_lat, clock_in_lng = p_lng,
      clock_in_accuracy_m = p_accuracy, clock_in_distance_m = d, clock_in_photo_path = p_photo, clock_in_sent_late = late;
  elsif p_action = 'out' then
    if a.clock_in_at is null then raise exception 'Clock in first'; end if;
    if a.clock_out_at is not null then raise exception 'You have already clocked out'; end if;
    if t < a.clock_in_at then raise exception 'Clock out can''t be before clock in'; end if;
    if t > s.ends_at + interval '4 hours' then raise exception 'Too late to clock out. Call the office.'; end if;
    update public.attendance set clock_out_at = t, clock_out_lat = p_lat, clock_out_lng = p_lng,
      clock_out_accuracy_m = p_accuracy, clock_out_distance_m = d, clock_out_photo_path = p_photo, clock_out_sent_late = late
    where shift_id = p_shift and profile_id = me;
  else
    raise exception 'Unknown action';
  end if;
  return json_build_object('ok', true, 'distance_m', d, 'at', t, 'sent_late', late);
end;
$$;
revoke all on function public.clock_at(uuid, text, double precision, double precision, double precision, text, timestamptz) from public, anon;
grant execute on function public.clock_at(uuid, text, double precision, double precision, double precision, text, timestamptz) to authenticated;

-- The old entry point now uses the same rules, with the server's time.
create or replace function public.clock(p_shift uuid, p_action text, p_lat double precision, p_lng double precision,
                                        p_accuracy double precision, p_photo text)
returns json language sql security definer set search_path = public as $$
  select public.clock_at(p_shift, p_action, p_lat, p_lng, p_accuracy, p_photo, null);
$$;
