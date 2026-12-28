-- Self-check for phones using the store app (migration 0045). Run with psql against a local copy of the database; it undoes itself.
begin;
do $$
declare u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); me uuid; other uuid; t text := repeat('A1', 32);
begin
  insert into auth.users (id) values (u), (u2);
  insert into public.profiles (first_name, last_name, user_id) values ('Test', 'Officer', u) returning id into me;
  insert into public.profiles (first_name, last_name, user_id) values ('Other', 'Officer', u2) returning id into other;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  set local role authenticated;
  perform public.save_app_device('apns', t);
  perform public.save_app_device('apns', t);
  assert (select count(*) from public.push_subscriptions where endpoint = 'apns:' || t and profile_id = me) = 1, 'saved once';
  begin
    perform public.save_app_device('apns', 'https://evil.example/' || t); raise exception 'took a bad token';
  exception when raise_exception then assert sqlerrm = 'Not a phone token', sqlerrm; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  perform public.save_app_device('apns', t);
  reset role;
  assert (select array_agg(profile_id) from public.push_subscriptions where endpoint = 'apns:' || t) = array[other], 'belongs to the last person to sign in';
  perform set_config('request.jwt.claims', '', true);
  set local role authenticated;
  begin
    perform public.save_app_device('fcm', t); raise exception 'saved while signed out';
  exception when raise_exception then assert sqlerrm = 'Not signed in', sqlerrm; end;
end $$;
rollback;
