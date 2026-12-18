-- Offer shifts by distance from home, and allow a manager to offer to staff who don't meet the rules (with a reason).

-- Where each staff member lives, looked up from their home postcode (filled in by the app via postcodes.io)
alter table public.profiles add column home_lat double precision;
alter table public.profiles add column home_lng double precision;
alter table public.profiles add column home_geocoded_postcode text;

-- Officers can't set their own home coordinates; only the app (as a manager) or the system can
create or replace function private.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not private.current_role_is(array['admin','manager']::public.app_role[]) then
    new.role := old.role;
    new.active := old.active;
    new.default_hourly_rate := old.default_hourly_rate;
    new.notes := old.notes;
    new.email := old.email;
    new.user_id := old.user_id;
    if new.postcode is not distinct from old.postcode then
      new.home_lat := old.home_lat;
      new.home_lng := old.home_lng;
      new.home_geocoded_postcode := old.home_geocoded_postcode;
    else
      new.home_lat := null;
      new.home_lng := null;
      new.home_geocoded_postcode := null;
    end if;
  end if;
  return new;
end;
$$;

-- Record who offered, how far away they live, and why when the usual rules were overridden
alter table public.shift_offers add column offered_by uuid references public.profiles(id) on delete set null;
alter table public.shift_offers add column distance_miles numeric(6,1);
alter table public.shift_offers add column override_reason text;

-- Everyone who could be offered a shift: distance from the site (miles, straight line) and
-- any reasons they don't meet the usual rules (empty = compliant).
create or replace function public.offer_candidates(p_shift uuid)
returns table (profile_id uuid, first_name text, last_name text, postcode text, has_push boolean,
               distance_miles numeric, issues text[])
language plpgsql stable security definer set search_path = public as $$
declare
  site_lat double precision; site_lng double precision;
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then raise exception 'Not allowed'; end if;
  select si.latitude, si.longitude into site_lat, site_lng
    from public.shifts sh join public.sites si on si.id = sh.site_id where sh.id = p_shift;
  return query
  select p.id, p.first_name, p.last_name, p.postcode,
         exists (select 1 from public.push_subscriptions ps where ps.profile_id = p.id),
         case when p.home_lat is null or site_lat is null then null
              else round((private.metres_between(p.home_lat, p.home_lng, site_lat, site_lng) / 1609.344)::numeric, 1) end,
         public.eligibility_issues(p_shift, p.id)
  from public.profiles p
  where p.active
  order by 6 nulls last, p.last_name, p.first_name;
end;
$$;
revoke all on function public.offer_candidates(uuid) from public, anon;
grant execute on function public.offer_candidates(uuid) to authenticated;
