-- Self-check for seen offers and bookings (migration 0046). Run with psql against a local copy of the database; it undoes itself.
begin;
do $$
declare cl uuid; si uuid; po uuid; u uuid := gen_random_uuid(); p uuid; q uuid; sh uuid; t timestamptz;
begin
  insert into auth.users (id) values (u);
  insert into public.profiles (first_name, last_name, user_id) values ('Seen', 'Officer', u) returning id into p;
  insert into public.profiles (first_name, last_name) values ('Other', 'Person') returning id into q;
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name) values ('Seen test role') returning id into po;
  insert into public.shifts (site_id, position_id, starts_at, ends_at) values (si, po, now() + interval '1 day', now() + interval '2 days') returning id into sh;
  insert into public.shift_offers (shift_id, profile_id) values (sh, p), (sh, q);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);

  perform public.mark_shift_seen(sh);
  assert (select seen_at = now() and seen_tracked from public.shift_offers where profile_id = p), 'offer seen';
  assert (select seen_at is null from public.shift_offers where profile_id = q), 'only their own';

  t := now() - interval '2 hours';
  update public.shift_offers set seen_at = t where profile_id = p;
  perform public.mark_shift_seen(sh);
  assert (select seen_at = t from public.shift_offers where profile_id = p), 'keeps the first time';
  insert into public.shift_applications (shift_id, profile_id, status) values (sh, p, 'applied');
  perform public.mark_shift_seen(sh);
  assert (select seen_at = t from public.shift_offers where profile_id = p), 'applying changes nothing';
  update public.shift_applications set status = 'confirmed', decided_at = now() - interval '1 hour' where shift_id = sh;
  perform public.mark_shift_seen(sh);
  assert (select seen_at = now() from public.shift_offers where profile_id = p), 'booking seen after the offer';
end $$;
rollback;
