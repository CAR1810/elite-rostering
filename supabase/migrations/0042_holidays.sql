-- Holiday requests and balances, in hours. The app records time off; holiday pay is worked out in payroll.
-- Records are never deleted: employers must keep holiday records for 6 years (from 6 April 2026).

-- One row. No balances are shown to anyone until a manager has confirmed these.
create table public.holiday_settings (
  id               boolean primary key default true check (id),
  leave_year_month integer not null check (leave_year_month between 1 and 12), -- starts on the 1st
  default_basis    text not null check (default_basis in ('irregular', 'none'))
);

-- Only for staff who differ from default_basis. irregular = 12.07% of hours worked, fixed = set hours a year, none = no paid holiday.
create table public.holiday_terms (
  profile_id     uuid primary key references public.profiles(id) on delete restrict,
  basis          text not null check (basis in ('irregular', 'fixed', 'none')),
  hours_per_year numeric(6,2) check (hours_per_year between 0 and 2000),
  check ((basis = 'fixed') = (hours_per_year is not null))
);

create table public.holiday_requests (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references public.profiles(id) on delete restrict,
  from_date       date not null,
  to_date         date not null check (to_date between from_date and from_date + 365),
  hours           numeric(6,2) check (hours between 0 and 2000), -- paid holiday hours: asked for, then as approved
  note            text check (length(note) <= 500),
  status          text not null default 'requested' check (status in ('requested', 'approved', 'refused', 'cancelled')),
  decided_at      timestamptz,
  decided_by      uuid references public.profiles(id),
  decision_reason text check (length(decision_reason) <= 500),
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles(id),
  check (status <> 'approved' or hours is not null)
);
create index holiday_requests_profile_idx on public.holiday_requests (profile_id, from_date);

-- Hours carried over, built up before the app, paid instead of taken, or put right. Counted in the leave year of the day.
create table public.holiday_adjustments (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  day        date not null,
  hours      numeric(6,2) not null check (hours <> 0 and hours between -2000 and 2000),
  reason     text not null check (length(btrim(reason)) between 1 and 300),
  created_at timestamptz not null default now(),
  created_by uuid default private.my_profile_id() references public.profiles(id)
);
create index holiday_adjustments_profile_idx on public.holiday_adjustments (profile_id);

-- Approved holiday marks each day as unavailable, so every existing booking and offer check picks it up.
alter table public.availability add column holiday_id uuid references public.holiday_requests(id);

alter table public.holiday_settings    enable row level security;
alter table public.holiday_terms       enable row level security;
alter table public.holiday_requests    enable row level security;
alter table public.holiday_adjustments enable row level security;
create policy holiday_settings_read on public.holiday_settings for select to authenticated using (true);
create policy holiday_settings_mgr on public.holiday_settings for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy holiday_terms_mgr on public.holiday_terms for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy holiday_requests_mgr on public.holiday_requests for select using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy holiday_requests_self on public.holiday_requests for select using (profile_id = private.my_profile_id());
create policy holiday_adjustments_mgr on public.holiday_adjustments for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy holiday_adjustments_self on public.holiday_adjustments for select using (profile_id = private.my_profile_id());

-- Requests only change through the functions below. Adjustments can be added but not altered: put a mistake right with another one.
revoke all on public.holiday_settings, public.holiday_terms, public.holiday_requests, public.holiday_adjustments from anon, authenticated;
grant select, insert, update on public.holiday_settings to authenticated;
grant select, insert, update, delete on public.holiday_terms to authenticated;
grant select on public.holiday_requests to authenticated;
grant select on public.holiday_adjustments to authenticated;
grant insert (profile_id, day, hours, reason) on public.holiday_adjustments to authenticated;

create trigger audit_holiday_settings after insert or update or delete on public.holiday_settings for each row execute function private.audit();
create trigger audit_holiday_terms after insert or update or delete on public.holiday_terms for each row execute function private.audit();
create trigger audit_holiday_requests after insert or update or delete on public.holiday_requests for each row execute function private.audit();
create trigger audit_holiday_adjustments after insert or update or delete on public.holiday_adjustments for each row execute function private.audit();

-- First day of the leave year that p_day falls in (null until the settings are saved).
create or replace function private.leave_year_start(p_day date)
returns date language sql stable security definer set search_path = public as $$
  select (make_date(extract(year from p_day)::int, leave_year_month, 1)
          - case when extract(month from p_day) < leave_year_month then interval '1 year' else interval '0' end)::date
    from public.holiday_settings;
$$;
revoke all on function private.leave_year_start(date) from public, anon, authenticated;

-- Holiday for the leave year p_day falls in: everyone for managers, only yourself for officers.
-- Irregular hours: 12.07% of the hours worked in each pay period, rounded to the nearest hour and added when the period ends
-- (Working Time Regulations 1998, reg 15B), up to 28 days. Only approved timesheets count.
-- shortcut: pay periods are calendar months. Add a setting if anyone is paid weekly or four-weekly.
create or replace function public.holiday_balances(p_day date default (now() at time zone 'Europe/London')::date)
returns table (profile_id uuid, basis text, year_start date, year_end date, hours_worked numeric, entitlement numeric,
               building numeric, adjusted numeric, used numeric, requested numeric, remaining numeric, avg_week numeric)
language sql stable security definer set search_path = public as $$
  with yr as (select private.leave_year_start(p_day) as d1, (private.leave_year_start(p_day) + interval '1 year')::date as d2,
                     (now() at time zone 'Europe/London')::date as today),
  who as (
    select p.id, coalesce(t.basis, s.default_basis) as basis, t.hours_per_year
      from public.profiles p cross join public.holiday_settings s left join public.holiday_terms t on t.profile_id = p.id
     where p.id = private.my_profile_id() or private.current_role_is(array['admin','manager']::public.app_role[])
  ),
  worked as (
    select a.profile_id, (sh.starts_at at time zone 'Europe/London')::date as day,
           greatest(0, extract(epoch from coalesce(a.adjusted_out_at, a.clock_out_at) - coalesce(a.adjusted_in_at, a.clock_in_at)) / 3600 - a.break_minutes / 60.0) as hrs
      from public.attendance a
      join who on who.id = a.profile_id
      join public.shifts sh on sh.id = a.shift_id
      join public.shift_applications sa on sa.shift_id = a.shift_id and sa.profile_id = a.profile_id
     where a.approved_at is not null and sa.status = 'confirmed' and sa.response <> 'declined' and sh.status <> 'cancelled'
       and coalesce(a.adjusted_in_at, a.clock_in_at) is not null and coalesce(a.adjusted_out_at, a.clock_out_at) is not null
  ),
  months as (
    select w.profile_id, sum(hrs) as hrs, round(sum(hrs) * 0.1207) as earned,
           date_trunc('month', day) + interval '1 month' <= yr.today as ended
      from worked w, yr where day >= yr.d1 and day < yr.d2 group by w.profile_id, date_trunc('month', day), yr.today
  ),
  earned as (
    select m.profile_id, sum(hrs) as hrs, coalesce(sum(m.earned) filter (where ended), 0) as done, coalesce(sum(m.earned) filter (where not ended), 0) as building
      from months m group by m.profile_id
  ),
  cap as (
    select w.profile_id, 28 * sum(hrs) / count(distinct day) as hrs from worked w, yr where day >= yr.d1 and day < yr.d2 group by w.profile_id
  ),
  week as (
    select w.profile_id, sum(hrs) / count(distinct date_trunc('week', day)) as hrs from worked w, yr where day > yr.today - 364 group by w.profile_id
  ),
  adj as (select a.profile_id, sum(a.hours) as hrs from public.holiday_adjustments a, yr where a.day >= yr.d1 and a.day < yr.d2 group by a.profile_id),
  req as (
    select r.profile_id, coalesce(sum(r.hours) filter (where status = 'approved'), 0) as used, coalesce(sum(r.hours) filter (where status = 'requested'), 0) as requested
      from public.holiday_requests r, yr where r.from_date >= yr.d1 and r.from_date < yr.d2 group by r.profile_id
  ),
  total as (
    select who.id, who.basis, coalesce(earned.hrs, 0) as worked,
           case who.basis when 'fixed' then who.hours_per_year when 'irregular' then round(least(coalesce(earned.done, 0), coalesce(cap.hrs, 0)), 2) else 0 end as entitlement,
           case when who.basis = 'irregular' then coalesce(earned.building, 0) else 0 end as building,
           coalesce(adj.hrs, 0) as adjusted, coalesce(req.used, 0) as used, coalesce(req.requested, 0) as requested, week.hrs as avg_week
      from who
      left join earned on earned.profile_id = who.id
      left join cap on cap.profile_id = who.id
      left join week on week.profile_id = who.id
      left join adj on adj.profile_id = who.id
      left join req on req.profile_id = who.id
  )
  select t.id, t.basis, yr.d1, yr.d2 - 1, round(t.worked, 2), t.entitlement, t.building, t.adjusted, t.used, t.requested,
         t.entitlement + t.adjusted - t.used, round(t.avg_week, 1)
    from total t, yr;
$$;

-- Ask for time off, or record it for someone (managers).
create or replace function public.request_holiday(p_from date, p_to date, p_hours numeric default null, p_note text default null, p_profile uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := private.my_profile_id(); who uuid := coalesce(p_profile, private.my_profile_id()); made uuid; next_year date;
  is_manager boolean := private.current_role_is(array['admin','manager']::public.app_role[]);
begin
  if me is null or (who <> me and not is_manager) then raise exception 'Not allowed'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'The last day must be on or after the first day'; end if;
  if p_to > p_from + 365 then raise exception 'That is more than a year. Check the dates'; end if;
  if not is_manager and p_from < (now() at time zone 'Europe/London')::date then raise exception 'Those dates have already started. Message the office instead'; end if;
  if p_hours < 0 or p_hours > 2000 then raise exception 'Check the number of hours'; end if;
  -- One at a time per person, so a double tap can't send the same request twice
  perform 1 from public.profiles where id = who for update;
  if exists (select 1 from public.holiday_requests where profile_id = who and status in ('requested', 'approved') and from_date <= p_to and to_date >= p_from) then
    raise exception 'There is already a holiday or request covering some of those days';
  end if;
  next_year := (private.leave_year_start(p_from) + interval '1 year')::date;
  if p_to >= next_year then
    raise exception 'The leave year ends on %. Send one request up to then and another from %', to_char(next_year - 1, 'FMDD Mon'), to_char(next_year, 'FMDD Mon');
  end if;
  insert into public.holiday_requests (profile_id, from_date, to_date, hours, note, created_by)
    values (who, p_from, p_to, p_hours, nullif(btrim(p_note), ''), me) returning id into made;
  return made;
end;
$$;

-- Approve or refuse. Approving takes them off any shift starting on those days (as an approved holiday release does),
-- drops their applications for others and marks the days unavailable. Returns how many booked shifts they came off.
create or replace function public.decide_holiday(p_id uuid, p_approve boolean, p_hours numeric default null, p_reason text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare r public.holiday_requests; released integer := 0;
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then raise exception 'Not allowed'; end if;
  select * into r from public.holiday_requests where id = p_id for update;
  if r.id is null or r.status <> 'requested' then raise exception 'This request has already been dealt with'; end if;
  if p_approve and p_hours is null then raise exception 'Enter the paid holiday hours, or 0 if it is unpaid'; end if;
  if not p_approve and nullif(btrim(p_reason), '') is null then raise exception 'Give a reason for refusing'; end if;
  update public.holiday_requests
     set status = case when p_approve then 'approved' else 'refused' end, hours = case when p_approve then p_hours else hours end,
         decision_reason = nullif(btrim(p_reason), ''), decided_at = now(), decided_by = private.my_profile_id()
   where id = p_id;
  if not p_approve then return 0; end if;

  insert into public.availability (profile_id, day, available, note, holiday_id)
    select r.profile_id, d::date, false, 'Holiday', p_id from generate_series(r.from_date, r.to_date, interval '1 day') d
    on conflict (profile_id, day) do update set available = false, holiday_id = excluded.holiday_id;

  update public.shift_applications sa
     set status = 'withdrawn', release_reason = 'holiday', release_requested_at = coalesce(sa.release_requested_at, now()),
         decided_at = now(), decided_by = private.my_profile_id()
    from public.shifts sh
   where sh.id = sa.shift_id and sa.profile_id = r.profile_id and sa.status = 'confirmed' and sa.response <> 'declined'
     and sh.status <> 'cancelled' and sh.starts_at > now()
     and (sh.starts_at at time zone 'Europe/London')::date between r.from_date and r.to_date;
  get diagnostics released = row_count;
  update public.shift_applications sa set status = 'withdrawn'
    from public.shifts sh
   where sh.id = sa.shift_id and sa.profile_id = r.profile_id and sa.status = 'applied'
     and (sh.starts_at at time zone 'Europe/London')::date between r.from_date and r.to_date;
  return released;
end;
$$;

-- Staff can take back a request that hasn't been answered. Managers can also cancel an approved holiday.
create or replace function public.cancel_holiday(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare is_manager boolean := private.current_role_is(array['admin','manager']::public.app_role[]);
begin
  update public.holiday_requests
     set status = 'cancelled', decided_at = now(), decided_by = private.my_profile_id()
   where id = p_id and (status = 'requested' and profile_id = private.my_profile_id() or status in ('requested', 'approved') and is_manager);
  if not found then raise exception 'This request can no longer be cancelled here. Message the office'; end if;
  -- Days they had already marked themselves stay marked
  delete from public.availability where holiday_id = p_id and note = 'Holiday';
  update public.availability set holiday_id = null where holiday_id = p_id;
end;
$$;

revoke all on function public.holiday_balances(date) from public, anon;
revoke all on function public.request_holiday(date, date, numeric, text, uuid) from public, anon;
revoke all on function public.decide_holiday(uuid, boolean, numeric, text) from public, anon;
revoke all on function public.cancel_holiday(uuid) from public, anon;
grant execute on function public.holiday_balances(date) to authenticated;
grant execute on function public.request_holiday(date, date, numeric, text, uuid) to authenticated;
grant execute on function public.decide_holiday(uuid, boolean, numeric, text) to authenticated;
grant execute on function public.cancel_holiday(uuid) to authenticated;
