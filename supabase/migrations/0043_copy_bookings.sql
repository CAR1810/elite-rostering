-- Carry booked staff onto copied shifts: p_to[i] is the copy of p_from[i]. One call, so a whole week is booked quickly and all or nothing.
-- Goes through the copies in date order, so the clash, hours and rest checks count bookings made earlier in the same copy.
-- Anyone who breaks a booking rule is left off and returned with the reasons in "issues" (empty = booked, awaiting their reply).
create function public.copy_bookings(p_from uuid[], p_to uuid[])
returns jsonb language plpgsql set search_path = public as $$
declare
  r record; found_issues text[]; result jsonb := '[]'; me uuid := private.my_profile_id();
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then raise exception 'Not allowed'; end if;
  for r in
    select t.id as shift_id, sa.profile_id, p.first_name || ' ' || p.last_name as name
      from unnest(p_from, p_to) as pair(from_id, to_id)
      join public.shifts t on t.id = pair.to_id
      join public.shift_applications sa on sa.shift_id = pair.from_id
      join public.profiles p on p.id = sa.profile_id
     where sa.status = 'confirmed' and sa.response <> 'declined' and sa.release_requested_at is null
     order by t.starts_at, t.id, name
  loop
    found_issues := public.eligibility_issues(r.shift_id, r.profile_id);
    if found_issues = '{}' then
      insert into public.shift_applications (shift_id, profile_id, status, decided_at, decided_by, assigned_manually, response)
        values (r.shift_id, r.profile_id, 'confirmed', now(), me, true, 'pending');
      insert into public.shift_offers (shift_id, profile_id, offered_by) values (r.shift_id, r.profile_id, me);
    end if;
    result := result || jsonb_build_object('shift_id', r.shift_id, 'profile_id', r.profile_id, 'name', r.name, 'issues', to_jsonb(found_issues));
  end loop;
  return result;
end;
$$;
revoke all on function public.copy_bookings(uuid[], uuid[]) from public, anon;
grant execute on function public.copy_bookings(uuid[], uuid[]) to authenticated;
