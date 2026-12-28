-- Self-check for repeat SIA checks (migration 0032). Run with psql against a local copy of the database; it undoes itself.
begin;
do $$
declare cl uuid; si uuid; po uuid; u uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); me uuid; sh uuid; lic uuid; n int; issues text[];
begin
  insert into auth.users (id) values (u), (mu);
  insert into public.profiles (first_name, last_name, user_id) values ('Test', 'Officer', u) returning id into me;
  insert into public.profiles (first_name, last_name, user_id, role) values ('Test', 'Manager', mu, 'manager');
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name, requires_sia, sia_licence_type) values ('SIA test role', true, 'Security Guard') returning id into po;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, now() + interval '1 day', now() + interval '32 hours') returning id into sh;
  insert into public.sia_licences (profile_id, licence_number, licence_type, expires_on, verified_on)
    values (me, '1234567890123456', 'Security Guard', current_date + 400, current_date) returning id into lic;

  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true);
  issues := public.eligibility_issues(sh, me);
  assert array_to_string(issues, ';') not like '%SIA licence%', 'checked licence can be booked';
  update public.sia_licences set problem = 'suspended', problem_at = now(), verified_on = null where id = lic;
  issues := public.eligibility_issues(sh, me);
  assert array_to_string(issues, ';') like '%SIA licence%', 'suspended licence is refused';
  begin
    update public.sia_licences set verified_on = current_date where id = lic;
    raise exception 'a licence was both checked and suspended';
  exception when check_violation then null;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.sia_licences set problem = null where id = lic;
  get diagnostics n = row_count;
  assert n = 0, 'officer cannot clear the problem';
  delete from public.sia_licences where id = lic;
  get diagnostics n = row_count;
  assert n = 0, 'officer cannot remove the licence';
  insert into public.sia_licences (profile_id, licence_number, licence_type, expires_on) values (me, '1234567890123457', 'Security Guard', current_date + 400) returning id into lic;
  delete from public.sia_licences where id = lic;
  get diagnostics n = row_count;
  assert n = 1, 'officer can still remove an unchecked licence';
  reset role;
  raise notice 'sia rechecks: all passed';
end $$;
rollback;
