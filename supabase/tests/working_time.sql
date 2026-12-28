-- Self-check for hours and rest warnings (migration 0033). Run with psql against a local copy of the database; it undoes itself.
begin;
-- Make the shift in its own statement: working_time_issues is stable, so it can't see a shift added in the same one.
create function pg_temp.book(who uuid, si uuid, po uuid, starts text, hrs numeric, booked boolean default true) returns uuid language plpgsql as $$
declare sh uuid;
begin
  insert into public.shifts (site_id, position_id, starts_at, ends_at)
    values (si, po, starts::timestamp at time zone 'Europe/London', (starts::timestamp at time zone 'Europe/London') + hrs * interval '1 hour') returning id into sh;
  if booked then insert into public.shift_applications (shift_id, profile_id, status) values (sh, who, 'confirmed'); end if;
  return sh;
end $$;
do $$
declare cl uuid; si uuid; po uuid; u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); boss uuid; p uuid; sh uuid; x uuid; r text[]; i int;
begin
  insert into auth.users (id) values (u), (u2);
  insert into public.profiles (first_name, last_name, user_id, role) values ('Test', 'Manager', u, 'manager') returning id into boss;
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name) values ('Hours test role') returning id into po;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);

  -- 2 June 2025 is a Monday
  insert into public.profiles (first_name, last_name) values ('Rest', 'A') returning id into p;
  sh := pg_temp.book(p, si, po, '2025-06-03 06:00', 8, false);
  assert public.working_time_issues(sh, p) = '{}', 'nothing booked, nothing to warn about';
  x := pg_temp.book(p, si, po, '2025-06-02 14:00', 8);
  r := public.working_time_issues(sh, p);
  assert r = array['Only 8 hours'' rest after their Mon 2 Jun 14:00 shift (11 needed)'], r::text;
  assert r <@ public.eligibility_issues(sh, p), 'shown with the other booking rules';
  update public.shift_applications set response = 'declined' where shift_id = x;
  assert public.working_time_issues(sh, p) = '{}', 'declined shifts do not count';
  update public.shift_applications set response = 'accepted' where shift_id = x;
  update public.shifts set status = 'cancelled' where id = x;
  assert public.working_time_issues(sh, p) = '{}', 'cancelled shifts do not count';

  insert into public.profiles (first_name, last_name) values ('Rest', 'B') returning id into p;
  perform pg_temp.book(p, si, po, '2025-06-02 08:00', 12);
  sh := pg_temp.book(p, si, po, '2025-06-03 07:00', 12, false);
  assert public.working_time_issues(sh, p) = '{}', 'exactly 11 hours is enough';
  sh := pg_temp.book(p, si, po, '2025-06-01 22:00', 8, false);
  r := public.working_time_issues(sh, p);
  assert r[1] = 'Only 2 hours'' rest before their Mon 2 Jun 08:00 shift (11 needed)', r::text;

  insert into public.profiles (first_name, last_name) values ('Split', 'Day') returning id into p;
  perform pg_temp.book(p, si, po, '2025-06-02 08:00', 4);
  sh := pg_temp.book(p, si, po, '2025-06-02 14:00', 4, false);
  assert public.working_time_issues(sh, p) = '{}', 'split day inside 13 hours is fine';
  sh := pg_temp.book(p, si, po, '2025-06-02 18:00', 4, false);
  r := public.working_time_issues(sh, p);
  assert r[1] like 'Only 6 hours'' rest after%', r::text;
  sh := pg_temp.book(p, si, po, '2025-06-10 08:00', 14, false);
  r := public.working_time_issues(sh, p);
  assert r = array['Shift is over 13 hours, so there''s less than 11 hours'' rest that day'], r::text;

  -- seven days running, 6 hours each: no day off, but not long hours
  insert into public.profiles (first_name, last_name) values ('No', 'Dayoff') returning id into p;
  for i in 0..5 loop perform pg_temp.book(p, si, po, (date '2025-06-04' + i)::text || ' 09:00', 6); end loop;
  sh := pg_temp.book(p, si, po, '2025-06-10 09:00', 6, false);
  assert public.working_time_issues(sh, p) = array['No full 24 hours off in 7 days'], 'seventh day in a row, across two weeks';
  sh := pg_temp.book(p, si, po, '2025-06-11 09:00', 6, false);
  assert public.working_time_issues(sh, p) = '{}', 'fine after a day off';

  -- 72 hours in a new starter's first week, then with an opt-out
  insert into public.profiles (first_name, last_name) values ('Long', 'Hours') returning id into p;
  for i in 0..4 loop perform pg_temp.book(p, si, po, (date '2025-06-02' + i)::text || ' 07:00', 12); end loop;
  sh := pg_temp.book(p, si, po, '2025-06-07 07:00', 12, false);
  x := sh;
  r := public.working_time_issues(sh, p);
  assert r = array['72 hours in one week', 'Averages 72 hours a week over 1 week (limit 48, no opt-out on record)'], r::text;
  update public.profiles set opt_out_48h_from = '2025-06-01' where id = p;
  assert public.working_time_issues(sh, p) = array['72 hours in one week'], 'opt-out only clears the average';
  update public.profiles set opt_out_48h_to = '2025-06-05' where id = p;
  assert array_length(public.working_time_issues(sh, p), 1) = 2, 'opt-out ended before the shift';
  -- a light week later brings the average down: (60 + 36) / 2 = 48, which is within the limit
  for i in 0..1 loop perform pg_temp.book(p, si, po, (date '2025-06-10' + i)::text || ' 07:00', 12); end loop;
  sh := pg_temp.book(p, si, po, '2025-06-12 07:00', 12, false);
  assert public.working_time_issues(sh, p) = '{}', 'average of exactly 48';
  -- over 17 weeks on, the first week has dropped out of the average and the divisor stops at 17
  sh := pg_temp.book(p, si, po, '2025-11-03 07:00', 12, false);
  assert public.working_time_issues(sh, p) = '{}', 'old weeks drop out';
  -- worked hours replace booked hours, minus unpaid breaks: 12 booked, 5 worked, so (48 + 5 + 36) / 2 < 48
  insert into public.attendance (shift_id, profile_id, clock_in_at, clock_out_at, break_minutes)
    select o.id, p, o.starts_at, o.starts_at + interval '6 hours', 60 from public.shifts o join public.shift_applications a on a.shift_id = o.id
     where a.profile_id = p and o.starts_at::date = '2025-06-06';
  r := public.working_time_issues(x, p);
  assert r[1] = '65 hours in one week', r::text;

  -- officers can't call it or record their own opt-out
  insert into public.profiles (first_name, last_name, user_id) values ('Own', 'Optout', u2) returning id into p;
  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  update public.profiles set opt_out_48h_from = '2025-01-01' where id = p;
  assert (select opt_out_48h_from from public.profiles where id = p) is null, 'officer cannot opt themselves out';
  begin
    perform public.working_time_issues(sh, p);
    raise exception 'officer could call it';
  exception when raise_exception then assert sqlerrm = 'Not allowed', sqlerrm;
  end;
  raise notice 'working time: all passed';
end $$;
rollback;
