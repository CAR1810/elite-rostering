-- Managers can see whether bank details have been added, without seeing the details.
create or replace function public.staff_has_bank(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select private.current_role_is(array['admin','manager']::public.app_role[])
     and exists (select 1 from public.bank_details where profile_id = p and account_number is not null);
$$;
create or replace function public.staff_with_bank()
returns table (profile_id uuid) language sql stable security definer set search_path = public as $$
  select b.profile_id from public.bank_details b
  where private.current_role_is(array['admin','manager']::public.app_role[]) and b.account_number is not null;
$$;
revoke all on function public.staff_has_bank(uuid) from public, anon;
revoke all on function public.staff_with_bank() from public, anon;
grant execute on function public.staff_has_bank(uuid) to authenticated;
grant execute on function public.staff_with_bank() to authenticated;
