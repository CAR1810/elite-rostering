-- Only restrict profile fields for signed-in non-managers. System updates (such as
-- linking a new login to its staff record) run without a signed-in user and must pass.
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
  end if;
  return new;
end;
$$;
