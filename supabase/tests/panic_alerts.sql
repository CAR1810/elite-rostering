-- Self-check for the panic button (migrations 0040 and 0048). Run with psql against a local copy of the database; it undoes itself.
begin;
do $$
declare cl uuid; si uuid; po uuid; u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  me uuid; other uuid; mgr uuid; sh uuid; later uuid; a uuid; b uuid;
begin
  insert into auth.users (id) values (u), (u2), (um);
  insert into public.profiles (first_name, last_name, user_id) values ('Test', 'Officer', u) returning id into me;
  insert into public.profiles (first_name, last_name, user_id) values ('Other', 'Officer', u2) returning id into other;
  insert into public.profiles (first_name, last_name, user_id, role) values ('Test', 'Manager', um, 'manager') returning id into mgr;
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name) values ('Panic test role') returning id into po;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, now() + interval '30 minutes', now() + interval '8 hours') returning id into sh;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, now() + interval '2 days', now() + interval '3 days') returning id into later;
  insert into public.shift_applications (shift_id, profile_id, status) values (sh, me, 'confirmed'), (later, me, 'confirmed');

  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  begin
    perform public.raise_panic(sh); raise exception 'not booked, but raised';
  exception when raise_exception then assert sqlerrm like 'The panic button only%', sqlerrm; end;

  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  begin
    perform public.raise_panic(later); raise exception 'days early, but raised';
  exception when raise_exception then assert sqlerrm like 'The panic button only%', sqlerrm; end;
  set local role authenticated;
  a := public.raise_panic(sh);
  assert a is not null, 'raised before clocking in';
  assert public.raise_panic(sh) = a, 'pressing again keeps one alarm';
  perform public.panic_location(a, 51.5, -0.1, 12.4);
  assert (select accuracy_m from public.panic_alerts where id = a) = 12, 'location saved';
  begin
    update public.panic_alerts set safe_at = now() where id = a; raise exception 'officer edited the alarm';
  exception when insufficient_privilege then null; end;
  update public.panic_alerts set closed_at = now(), outcome = 'x' where id = a;
  assert (select closed_at is null from public.panic_alerts where id = a), 'officer cannot close it';

  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  assert (select count(*) from public.panic_alerts) = 0, 'other officers see nothing';
  perform public.panic_safe(a);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  assert (select safe_at is null from public.panic_alerts where id = a), 'nobody else can mark it safe';
  perform public.panic_safe(a);
  assert (select safe_at is not null and closed_at is null from public.panic_alerts where id = a), 'safe, but still open for a manager';
  b := public.raise_panic(sh);
  assert b <> a, 'pressing after saying safe is a new alarm';

  perform set_config('request.jwt.claims', json_build_object('sub', um)::text, true);
  update public.panic_alerts set acknowledged_at = now(), acknowledged_by = mgr where id = b;
  begin
    update public.panic_alerts set closed_at = now(), outcome = ' ' where id = b; raise exception 'closed without an outcome';
  exception when check_violation then null; end;
  update public.panic_alerts set closed_at = now(), closed_by = mgr, outcome = 'Police attended' where id = b;
  assert (select closed_at is not null from public.panic_alerts where id = b), 'manager closed it';
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  a := public.raise_panic(sh, true);
  assert (select fall from public.panic_alerts where id = a), 'fall alert marked as one';
  assert not (select fall from public.panic_alerts where id = b), 'a pressed alert is not a fall';
  reset role;
  raise notice 'panic alerts: all passed';
end $$;
rollback;
