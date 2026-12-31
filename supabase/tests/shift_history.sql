-- Self-check for removal reasons and job history (migration 0047). Run with psql against a local copy of the database; it undoes itself.
begin;
do $$
declare cl uuid; si uuid; po uuid; m uuid := gen_random_uuid(); o uuid := gen_random_uuid(); mgr uuid; off uuid; sh uuid; other uuid; r record;
begin
  insert into auth.users (id) values (m), (o);
  insert into public.profiles (first_name, last_name, user_id, role) values ('Test', 'Manager', m, 'manager') returning id into mgr;
  insert into public.profiles (first_name, last_name, user_id) values ('Test', 'Officer', o) returning id into off;
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name, requires_sia) values ('History test role', false) returning id into po;

  perform set_config('request.jwt.claims', json_build_object('sub', m)::text, true);
  set local role authenticated;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, now() + interval '1 day', now() + interval '2 days') returning id into sh;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, now() + interval '1 day', now() + interval '2 days') returning id into other;
  insert into public.shift_applications (shift_id, profile_id, status) values (sh, off, 'confirmed'), (other, off, 'confirmed');
  begin
    update public.shift_applications set status = 'declined', removal_reason = 'other', removal_note = ' ' where shift_id = sh;
    raise exception 'other was accepted without details';
  exception when check_violation then null;
  end;
  update public.shift_applications set status = 'declined', removal_reason = 'no_show' where shift_id = sh;

  select * into r from public.shift_history(sh) where table_name = 'shift_applications' and changes ? 'removal_reason' and action = 'update';
  assert r.actor_id = mgr and r.actor_name = 'Test Manager' and r.staff_name = 'Test Officer' and r.changes -> 'removal_reason' ->> 1 = 'no_show', r::text;
  assert (select count(*) from public.shift_history(sh) where table_name = 'shifts' and action = 'insert') = 1, 'posting the job is there, and only this job';
  assert (select count(*) from public.shift_history(sh) where table_name = 'shift_applications') = 2, 'only this job''s bookings';

  perform set_config('request.jwt.claims', json_build_object('sub', o)::text, true);
  begin
    perform public.shift_history(sh);
    raise exception 'an officer read the history';
  exception when raise_exception then assert sqlerrm = 'Not allowed', sqlerrm;
  end;
end $$;
rollback;
\echo shift_history: all passed
