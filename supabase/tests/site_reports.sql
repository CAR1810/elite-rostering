-- Self-check for site report logging (migration 0041). Run with psql against a local copy of the database; it undoes itself.
begin;
do $$
declare cl uuid; si uuid; m uuid := gen_random_uuid(); o uuid := gen_random_uuid(); mgr uuid; r record;
begin
  insert into auth.users (id) values (m), (o);
  insert into public.profiles (first_name, last_name, user_id, role) values ('Test', 'Manager', m, 'manager') returning id into mgr;
  insert into public.profiles (first_name, last_name, user_id) values ('Test', 'Officer', o);
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;

  perform set_config('request.jwt.claims', json_build_object('sub', m)::text, true);
  perform public.log_site_report(si, '2026-12-01', '2026-12-31', array[3, 4]);
  select * into r from public.audit_log where table_name = 'site_reports' and actor_id = mgr;
  assert r.action = 'export' and r.changes = '{"site":"Test site","client":"Test client","from":"2026-12-01","to":"2026-12-31","incidents":[3,4]}'::jsonb, 'logged';
  begin
    perform public.log_site_report(gen_random_uuid(), '2026-12-01', '2026-12-31', '{}');
    raise exception 'unknown site was accepted';
  exception when raise_exception then assert sqlerrm = 'Site not found', sqlerrm;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', o)::text, true);
  begin
    perform public.log_site_report(si, '2026-12-01', '2026-12-31', '{}');
    raise exception 'an officer made a report';
  exception when raise_exception then assert sqlerrm = 'Only managers can make site reports', sqlerrm;
  end;
end $$;
rollback;
