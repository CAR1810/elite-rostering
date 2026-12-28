-- Self-check for bringing staff across on copied shifts (migration 0043). Run with psql against a local copy of the database; it undoes itself.
begin;
create function pg_temp.shift(si uuid, po uuid, starts text, hrs numeric) returns uuid language sql as $$
  insert into public.shifts (site_id, position_id, starts_at, ends_at, officers_needed)
    values (si, po, starts::timestamp at time zone 'Europe/London', (starts::timestamp at time zone 'Europe/London') + hrs * interval '1 hour', 2) returning id
$$;
create function pg_temp.officer(po uuid, last text) returns uuid language plpgsql as $$
declare p uuid;
begin
  insert into public.profiles (first_name, last_name) values ('Copy', last) returning id into p;
  insert into public.profile_positions (profile_id, position_id) values (p, po);
  insert into public.vetting_files (profile_id, status) values (p, 'complete')
    on conflict (profile_id) do update set status = 'complete';
  return p;
end $$;
do $$
declare cl uuid; si uuid; po uuid; u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); boss uuid;
  good uuid; tired uuid; off uuid; leaving uuid; declined uuid; f1 uuid; f2 uuid; t1 uuid; t2 uuid; r jsonb;
begin
  insert into auth.users (id) values (u), (u2);
  insert into public.profiles (first_name, last_name, user_id, role) values ('Test', 'Manager', u, 'manager') returning id into boss;
  insert into public.profiles (first_name, last_name, user_id) values ('Test', 'Officer', u2);
  insert into public.clients (name) values ('Test client') returning id into cl;
  insert into public.sites (client_id, name, address) values (cl, 'Test site', 'x') returning id into si;
  insert into public.positions (name, requires_sia) values ('Copy test role', false) returning id into po;
  good := pg_temp.officer(po, 'Good'); tired := pg_temp.officer(po, 'Tired'); off := pg_temp.officer(po, 'Off');
  leaving := pg_temp.officer(po, 'Leaving'); declined := pg_temp.officer(po, 'Declined');

  f1 := pg_temp.shift(si, po, '2025-06-02 14:00', 8); f2 := pg_temp.shift(si, po, '2025-06-03 06:00', 8);
  t1 := pg_temp.shift(si, po, '2025-06-09 14:00', 8); t2 := pg_temp.shift(si, po, '2025-06-10 06:00', 8);
  insert into public.shift_applications (shift_id, profile_id, status, response) values
    (f1, good, 'confirmed', 'accepted'), (f1, off, 'confirmed', 'accepted'), (f1, declined, 'confirmed', 'declined'),
    (f1, tired, 'confirmed', 'accepted'), (f2, tired, 'confirmed', 'accepted');
  insert into public.shift_applications (shift_id, profile_id, status, response, release_requested_at, release_reason)
    values (f1, leaving, 'confirmed', 'accepted', now(), 'holiday');
  insert into public.availability (profile_id, day, available) values (off, '2025-06-09', false);

  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true);
  set local role authenticated;
  begin
    perform public.copy_bookings(array[f1], array[t1]);
    raise exception 'an officer copied bookings';
  exception when raise_exception then assert sqlerrm = 'Not allowed', sqlerrm;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  r := public.copy_bookings(array[f2, f1], array[t2, t1]); -- order given must not matter
  reset role;

  assert jsonb_array_length(r) = 4, 'people who declined or asked to be released are not brought across: ' || r;
  assert (select array_agg(profile_id order by profile_id) from public.shift_applications where shift_id = t1)
       = (select array_agg(x order by x) from unnest(array[good, tired]) x), 'the first shift gets those free that day';
  assert (select count(*) from public.shift_applications where shift_id = t2) = 0, 'a booking made in this copy counts for rest on the next shift';
  assert exists (select 1 from jsonb_array_elements(r) x where x->>'profile_id' = off::text and x->'issues'->>0 = 'Marked as unavailable that day'), r::text;
  assert exists (select 1 from jsonb_array_elements(r) x where x->>'shift_id' = t2::text and x->'issues'->>0 like 'Only 8 hours'' rest%'), r::text;
  assert (select bool_and(status = 'confirmed' and response = 'pending' and assigned_manually and decided_by = boss) from public.shift_applications where shift_id = t1), 'they must accept again';
  assert (select count(*) from public.shift_offers where shift_id = t1 and offered_by = boss) = 2, 'recorded as offered';
  assert (select status from public.shifts where id = t1) = 'filled' and (select status from public.shifts where id = t2) = 'open', 'shift status follows';
end $$;
rollback;
\echo copy_bookings: all passed
