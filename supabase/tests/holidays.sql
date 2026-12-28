-- Self-check for holidays (migration 0042). Run with psql against a local copy of the database; it undoes itself.
begin;
create function pg_temp.worked(who uuid, si uuid, po uuid, d date, hrs numeric, approved boolean default true) returns uuid language plpgsql as $$
declare sh uuid; s timestamptz := (d + time '08:00') at time zone 'Europe/London';
begin
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, s, s + hrs * interval '1 hour') returning id into sh;
  insert into public.shift_applications (shift_id, profile_id, status) values (sh, who, 'confirmed');
  insert into public.attendance (shift_id, profile_id, clock_in_at, clock_out_at, break_minutes, approved_at)
    values (sh, who, s, s + hrs * interval '1 hour' + interval '30 minutes', 30, case when approved then now() end);
  return sh;
end $$;
create function pg_temp.fails(q text, msg text) returns void language plpgsql as $$
begin
  begin execute q; exception when raise_exception then assert sqlerrm like msg || '%', sqlerrm; return; end;
  raise exception using message = 'should have failed: ' || q, errcode = 'assert_failure';
end $$;
do $$
declare cl uuid; si uuid; po uuid; u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); boss uuid; p uuid; q uuid; r record; h uuid; sh uuid; sh2 uuid; sh3 uuid; n int;
  today date := (now() at time zone 'Europe/London')::date; lm date := date_trunc('month', now() at time zone 'Europe/London')::date - interval '1 month';
begin
  delete from public.holiday_settings;
  insert into auth.users (id) values (u), (u2);
  insert into public.profiles (first_name, last_name, user_id, role) values ('Test', 'Manager', u, 'manager') returning id into boss;
  insert into public.profiles (first_name, last_name, user_id) values ('Hol', 'Officer', u2) returning id into p;
  insert into public.profiles (first_name, last_name) values ('Other', 'Person') returning id into q;
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name) values ('Holiday test role') returning id into po;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  assert (select count(*) from public.holiday_balances()) = 0, 'no balances until settings are saved';

  -- gov.uk examples: 68 hours earns 8, 70 hours earns 8; 30 hours earns 4 (3.6 rounded up). Leave year April to March.
  insert into public.holiday_settings (leave_year_month, default_basis) values (4, 'irregular');
  assert private.leave_year_start('2025-03-31') = '2024-04-01' and private.leave_year_start('2025-04-01') = '2025-04-01', 'leave year';
  for i in 0..6 loop perform pg_temp.worked(p, si, po, date '2025-06-02' + i, case when i = 6 then 8 else 10 end); end loop;
  for i in 0..2 loop perform pg_temp.worked(p, si, po, date '2025-07-07' + i, 10); end loop;
  perform pg_temp.worked(p, si, po, '2025-07-20', 12, false);   -- not approved
  perform pg_temp.worked(p, si, po, '2025-03-31', 12);          -- last leave year
  select * into r from public.holiday_balances('2025-08-01') where profile_id = p;
  assert r.hours_worked = 98 and r.entitlement = 12 and r.remaining = 12 and r.building = 0, r::text;
  assert r.year_start = '2025-04-01' and r.year_end = '2026-03-31', r::text;

  -- never more than 28 days: 300 days of 8 hours would earn about 290 hours, the limit is 28 x 8
  for i in 0..299 loop perform pg_temp.worked(q, si, po, date '2025-04-01' + i, 8); end loop;
  select * into r from public.holiday_balances('2025-08-01') where profile_id = q;
  assert r.entitlement = 224, r::text;

  -- this month's hours are shown as building up, not yet earned
  perform pg_temp.worked(p, si, po, today, 10);
  select * into r from public.holiday_balances() where profile_id = p;
  assert r.building = 1 and r.avg_week = 10, r::text;

  -- fixed hours, adjustments, self-employed
  insert into public.holiday_terms values (q, 'fixed', 224);
  insert into public.holiday_adjustments (profile_id, day, hours, reason) values (q, today, -24, 'Taken before the app');
  select * into r from public.holiday_balances() where profile_id = q;
  assert r.entitlement = 224 and r.remaining = 200, r::text;
  update public.holiday_terms set basis = 'none', hours_per_year = null where profile_id = q;
  assert (select entitlement from public.holiday_balances() where profile_id = q) = 0, 'self-employed';

  -- officer asks; sees only their own balance
  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  assert (select array_agg(profile_id) from public.holiday_balances()) = array[p], 'own balance only';
  perform pg_temp.fails(format('select public.request_holiday(%L, %L, 8, null, %L)', today + 5, today + 6, q), 'Not allowed');
  perform pg_temp.fails(format('select public.request_holiday(%L, %L)', today - 1, today + 6), 'Those dates have already started');
  perform pg_temp.fails(format('select public.request_holiday(%L, %L)', today + 6, today + 5), 'The last day');
  perform pg_temp.fails($q$select public.request_holiday('2030-03-30', '2030-04-02')$q$, 'The leave year ends on 31 Mar');
  h := public.request_holiday('2030-06-03', '2030-06-05', 24, ' Spain ');
  perform pg_temp.fails($q$select public.request_holiday('2030-06-05', '2030-06-09')$q$, 'There is already a holiday');
  perform pg_temp.fails(format('select public.decide_holiday(%L, true, 24)', h), 'Not allowed');
  perform public.cancel_holiday(h);
  h := public.request_holiday('2030-06-03', '2030-06-05', 24, 'Spain');

  -- manager approves: comes off booked shifts, applications dropped, days blocked
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, '2030-06-04 08:00+01', '2030-06-04 18:00+01') returning id into sh;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, '2030-06-05 23:30+01', '2030-06-06 06:00+01') returning id into sh2;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, '2030-06-06 08:00+01', '2030-06-06 18:00+01') returning id into sh3;
  insert into public.shift_applications (shift_id, profile_id, status) values (sh, p, 'confirmed'), (sh2, p, 'applied'), (sh3, p, 'confirmed');
  assert (select status from public.shifts where id = sh) = 'filled';
  insert into public.availability (profile_id, day, note) values (p, '2030-06-03', 'Dentist');
  perform pg_temp.fails(format('select public.decide_holiday(%L, false)', h), 'Give a reason');
  perform pg_temp.fails(format('select public.decide_holiday(%L, true)', h), 'Enter the paid holiday hours');
  n := public.decide_holiday(h, true, 20);
  assert n = 1, 'one shift released';
  assert (select status = 'open' from public.shifts where id = sh), 'shift needs covering again';
  assert (select status = 'withdrawn' and release_reason = 'holiday' from public.shift_applications where shift_id = sh), 'released for holiday';
  assert (select status = 'withdrawn' from public.shift_applications where shift_id = sh2), 'application dropped';
  assert (select status = 'confirmed' from public.shift_applications where shift_id = sh3), 'day after is untouched';
  assert (select count(*) from public.availability where profile_id = p and holiday_id = h and not available) = 3, 'days blocked';
  assert public.eligibility_issues(sh, p) @> array['Marked as unavailable that day'], 'booking check picks it up';
  assert (select used from public.holiday_balances('2030-06-01') where profile_id = p) = 20, 'counted as approved, not as asked';
  perform pg_temp.fails(format('select public.decide_holiday(%L, true, 20)', h), 'This request has already');

  -- officer can't undo an approved holiday; manager can, and days marked by the officer stay
  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  perform pg_temp.fails(format('select public.cancel_holiday(%L)', h), 'This request can no longer');
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  perform public.cancel_holiday(h);
  assert (select array_agg(day) from public.availability where profile_id = p) = array[date '2030-06-03'], 'only their own day is left';
  assert (select used from public.holiday_balances('2030-06-01') where profile_id = p) = 0, 'given back';
end $$;

-- As the database roles the app uses: officers can read their own rows and write nothing directly
create temp table ids as select p.id, p.user_id from public.profiles p where first_name = 'Hol' and last_name = 'Officer';
grant select on ids to authenticated;
select set_config('request.jwt.claims', json_build_object('sub', (select user_id from ids))::text, true);
set local role authenticated;
do $$
declare q text;
begin
  assert (select count(*) > 0 and bool_and(profile_id = (select id from ids)) from public.holiday_requests), 'own requests only';
  assert (select count(*) from public.holiday_adjustments) = 0, 'not other people''s adjustments';
  foreach q in array array[
    'insert into public.holiday_requests (profile_id, from_date, to_date, hours, status) select id, ''2031-01-01'', ''2031-01-02'', 8, ''approved'' from ids',
    'update public.holiday_requests set status = ''approved''',
    'insert into public.holiday_adjustments (profile_id, day, hours, reason) select id, ''2031-01-01'', 100, ''x'' from ids',
    'insert into public.holiday_terms select id, ''fixed'', 500 from ids'] loop
    begin execute q; raise exception using message = 'officer could run: ' || q, errcode = 'assert_failure';
    exception when insufficient_privilege then null; end;
  end loop;
  raise notice 'holidays: all passed';
end $$;
rollback;
