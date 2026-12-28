-- Repeat SIA checks. verified_on = the last date a manager saw the licence active on the SIA register.
-- When a recheck finds it isn't, problem is set and verified_on cleared, so every booking rule that
-- asks for a checked licence refuses it straight away.
alter table public.sia_licences add column problem text check (problem in ('suspended', 'revoked', 'not_found'));
alter table public.sia_licences add column problem_at timestamptz;
alter table public.sia_licences add constraint sia_problem_not_verified check (problem is null or verified_on is null);

-- Officers can change or remove their own unchecked licences, but not one the office found a problem with.
drop policy sia_self_insert on public.sia_licences;
drop policy sia_self_update on public.sia_licences;
drop policy sia_self_delete on public.sia_licences;
create policy sia_self_insert on public.sia_licences for insert
  with check (profile_id = private.my_profile_id() and verified_on is null and verified_by is null and problem is null);
create policy sia_self_update on public.sia_licences for update
  using (profile_id = private.my_profile_id() and verified_on is null and problem is null)
  with check (profile_id = private.my_profile_id() and verified_on is null and verified_by is null and problem is null);
create policy sia_self_delete on public.sia_licences for delete
  using (profile_id = private.my_profile_id() and verified_on is null and problem is null);
