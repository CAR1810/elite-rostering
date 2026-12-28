-- Self-check for check calls (migration 0029). Run with psql against a local copy of the database; it undoes itself.
begin;
do $$
declare cl uuid; si uuid; po uuid; u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); me uuid; other uuid;
  sh uuid; fut uuid; off uuid; d timestamptz; n int; t0 timestamptz := now() - interval '2 hours 5 minutes';
begin
  insert into auth.users (id) values (u), (u2);
  insert into public.profiles (first_name, last_name, user_id) values ('Test', 'Officer', u) returning id into me;
  insert into public.profiles (first_name, last_name, user_id) values ('Other', 'Officer', u2) returning id into other;
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name) values ('Check call test role') returning id into po;

  -- the site's setting reaches future shifts, but not ones set by hand
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, now() + interval '1 day', now() + interval '2 days') returning id into fut;
  insert into public.shifts (site_id, position_id, starts_at, ends_at, check_call_mins) values (si, po, now() + interval '1 day', now() + interval '2 days', 0) returning id into off;
  update public.sites set check_call_mins = 60 where id = si;
  assert (select check_call_mins from public.shifts where id = fut) = 60, 'future shift updated';
  assert (select check_call_mins from public.shifts where id = off) = 0, 'hand-set shift kept';

  -- started 2h05 ago, clocked in 1h ago: 1h call came before clock-in, so only the 2h one counts so far
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, t0, t0 + interval '4 hours') returning id into sh;
  assert (select check_call_mins from public.shifts where id = sh) = 60, 'new shift takes the site setting';
  insert into public.shift_applications (shift_id, profile_id, status) values (sh, me, 'confirmed');
  insert into public.attendance (shift_id, profile_id, clock_in_at) values (sh, me, now() - interval '60 minutes');
  select count(*) into n from public.check_call_schedule where shift_id = sh;
  assert n = 2, 'calls at 2h and 3h only (not before clock-in, not at the end)';

  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  begin
    perform public.make_check_call(sh);
    raise exception 'someone else made the call';
  exception when raise_exception then
    assert sqlerrm like 'No check call is due%', sqlerrm;
  end;
  set local role authenticated;
  assert (select count(*) from public.check_call_schedule) = 0, 'other officers see nothing';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  d := public.make_check_call(sh);
  assert d = t0 + interval '2 hours', 'counts for the call that was due';
  assert public.make_check_call(sh) = d and (select count(*) from public.check_calls where shift_id = sh) = 1, 'pressing twice is harmless';
  set local role authenticated;
  assert (select count(*) from public.check_call_schedule where made_at is not null) = 1, 'officer sees own';
  begin
    insert into public.check_calls (shift_id, profile_id, due_at) values (sh, me, now());
    raise exception 'officer wrote a check call directly';
  exception when insufficient_privilege then null;
  end;
  reset role;

  update public.attendance set clock_out_at = now() where shift_id = sh;
  assert (select count(*) from public.check_call_schedule where shift_id = sh) = 1, 'none due after clocking out';
  raise notice 'check calls: all passed';
end $$;
rollback;
