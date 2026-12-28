-- Warn managers when a booking means long hours or too little rest (Working Time Regulations 1998, regs 4, 10 and 11).
-- These are warnings: a manager can still book with an override and a reason, like the other booking rules.

-- Signed agreement to work more than 48 hours a week on average. The employer must keep a record of it (reg 4(2)).
alter table public.profiles add column opt_out_48h_from date;
alter table public.profiles add column opt_out_48h_to date;
alter table public.profiles add constraint opt_out_48h_dates check (opt_out_48h_to is null or opt_out_48h_to >= opt_out_48h_from);

-- As in 0023, plus: officers can't record their own opt-out
create or replace function private.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not private.current_role_is(array['admin','manager']::public.app_role[]) then
    new.role := old.role;
    new.active := old.active;
    new.default_hourly_rate := old.default_hourly_rate;
    new.notes := old.notes;
    new.email := old.email;
    new.user_id := old.user_id;
    new.opt_out_48h_from := old.opt_out_48h_from;
    new.opt_out_48h_to := old.opt_out_48h_to;
    if new.postcode is not distinct from old.postcode then
      new.home_lat := old.home_lat;
      new.home_lng := old.home_lng;
      new.home_geocoded_postcode := old.home_geocoded_postcode;
    else
      new.home_lat := null;
      new.home_lng := null;
      new.home_geocoded_postcode := null;
    end if;
  end if;
  return new;
end;
$$;

create index shift_applications_profile_idx on public.shift_applications (profile_id);

-- How long the run of shifts around p_shift lasts, first start to last end, where a run has no break of p_rest or longer.
create or replace function private.run_without_rest(p_shift uuid, p_profile uuid, p_rest interval)
returns interval language sql stable security definer set search_path = public as $$
  with target as (select id, starts_at, ends_at from public.shifts where id = p_shift),
  b as (
    select id, starts_at, ends_at from target
    union all
    select o.id, o.starts_at, o.ends_at
      from public.shift_applications sa join public.shifts o on o.id = sa.shift_id, target t
     where sa.profile_id = p_profile and sa.status = 'confirmed' and sa.response <> 'declined'
       and o.id <> t.id and o.status <> 'cancelled'
       and o.starts_at > t.starts_at - interval '8 days' and o.starts_at < t.ends_at + interval '8 days'
  ),
  marked as (
    select *, case when starts_at - max(ends_at) over (order by starts_at, id rows between unbounded preceding and 1 preceding) < p_rest then 0 else 1 end as is_new
      from b
  ),
  runs as (select *, sum(is_new) over (order by starts_at, id) as run from marked)
  select max(ends_at) - min(starts_at) from runs where run = (select run from runs where id = p_shift);
$$;

-- Hours and rest warnings if this person worked this shift on top of what they're already booked for (empty = fine).
create or replace function public.working_time_issues(p_shift uuid, p_profile uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  s record; near record; issues text[] := '{}';
  week_start date; first_week date; from_week date; weeks int;
  week_hours numeric; total_hours numeric; opted_out boolean;
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then raise exception 'Not allowed'; end if;
  select starts_at, ends_at, (starts_at at time zone 'Europe/London')::date as day into s from public.shifts where id = p_shift;
  if not found then return issues; end if;

  -- 11 hours' rest in each 24: broken when a run of shifts without an 11-hour break lasts over 13 hours.
  -- (Two short shifts in one day are fine if the whole day fits in 13 hours.)
  if private.run_without_rest(p_shift, p_profile, interval '11 hours') > interval '13 hours' then
    select o.starts_at, o.starts_at >= s.ends_at as is_after,
           case when o.starts_at >= s.ends_at then o.starts_at - s.ends_at else s.starts_at - o.ends_at end as gap
      into near
      from public.shift_applications sa join public.shifts o on o.id = sa.shift_id
     where sa.profile_id = p_profile and sa.status = 'confirmed' and sa.response <> 'declined'
       and o.id <> p_shift and o.status <> 'cancelled'
       and (o.starts_at >= s.ends_at and o.starts_at < s.ends_at + interval '11 hours'
         or o.ends_at <= s.starts_at and o.ends_at > s.starts_at - interval '11 hours')
     order by gap limit 1;
    if found then
      issues := issues || format('Only %s hours'' rest %s their %s shift (11 needed)',
        trim_scale(round(extract(epoch from near.gap) / 3600, 1)), case when near.is_after then 'before' else 'after' end,
        to_char(near.starts_at at time zone 'Europe/London', 'Dy FMDD Mon HH24:MI'));
    elsif s.ends_at - s.starts_at > interval '13 hours' then
      issues := issues || 'Shift is over 13 hours, so there''s less than 11 hours'' rest that day'::text;
    end if;
  end if;

  -- 24 hours off in each 7 days: broken when a run without a 24-hour break lasts over 6 days.
  if private.run_without_rest(p_shift, p_profile, interval '24 hours') > interval '6 days' then
    issues := issues || 'No full 24 hours off in 7 days'::text;
  end if;

  -- Hours by Monday-to-Sunday week: worked hours once clocked in and out, booked hours otherwise.
  -- shortcut: 17 weeks up to the week of this shift, not later weeks already booked. Check those too if shifts are often booked out of order.
  week_start := date_trunc('week', s.day)::date;
  with b as (
    select date_trunc('week', o.starts_at at time zone 'Europe/London')::date as wk,
           greatest(0, extract(epoch from
             case when coalesce(a.adjusted_in_at, a.clock_in_at) is not null and coalesce(a.adjusted_out_at, a.clock_out_at) is not null
                  then coalesce(a.adjusted_out_at, a.clock_out_at) - coalesce(a.adjusted_in_at, a.clock_in_at)
                  else o.ends_at - o.starts_at end) / 3600 - coalesce(a.break_minutes, 0) / 60.0) as hrs
      from public.shift_applications sa
      join public.shifts o on o.id = sa.shift_id
      left join public.attendance a on a.shift_id = sa.shift_id and a.profile_id = sa.profile_id
     where sa.profile_id = p_profile and sa.status = 'confirmed' and sa.response <> 'declined'
       and o.id <> p_shift and o.status <> 'cancelled'
    union all
    select week_start, extract(epoch from s.ends_at - s.starts_at) / 3600
  )
  select min(wk), sum(hrs) filter (where wk = week_start), sum(hrs) filter (where wk between week_start - 16 * 7 and week_start)
    into first_week, week_hours, total_hours from b;

  if week_hours > 60 then
    issues := issues || format('%s hours in one week', trim_scale(round(week_hours, 1)));
  end if;

  -- 48 hours a week on average over 17 weeks, or since their first shift here if that's more recent (reg 4(4)).
  -- Security work can sometimes be averaged over 26 weeks (reg 4(5)); 17 warns sooner and also covers cleaners.
  from_week := greatest(first_week, week_start - 16 * 7);
  weeks := (week_start - from_week) / 7 + 1;
  select coalesce(opt_out_48h_from <= s.day and (opt_out_48h_to is null or opt_out_48h_to >= s.day), false)
    into opted_out from public.profiles where id = p_profile;
  if total_hours / weeks > 48 and not opted_out then
    issues := issues || format('Averages %s hours a week over %s (limit 48, no opt-out on record)',
      trim_scale(round(total_hours / weeks, 1)), case when weeks = 1 then '1 week' else weeks || ' weeks' end);
  end if;
  return issues;
end;
$$;
revoke all on function private.run_without_rest(uuid, uuid, interval) from public, anon, authenticated;
revoke all on function public.working_time_issues(uuid, uuid) from public, anon;
grant execute on function public.working_time_issues(uuid, uuid) to authenticated;

-- As in 0011, plus the hours and rest warnings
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
  issues := issues || public.working_time_issues(p_shift, p_profile);
  return issues;
end;
$$;
