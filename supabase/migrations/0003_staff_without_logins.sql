-- Staff records can exist before the officer has a login.
-- profiles.id is now its own id; profiles.user_id links to the login when it exists.

alter table public.profiles drop constraint profiles_id_fkey;
alter table public.profiles alter column id set default gen_random_uuid();
alter table public.profiles add column user_id uuid unique references auth.users(id) on delete set null;
create unique index profiles_email_lower_idx on public.profiles (lower(email)) where email is not null;

-- Role check now goes through user_id
create or replace function private.current_role_is(roles public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and role = any(roles) and active);
$$;

create or replace function private.my_profile_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where user_id = auth.uid();
$$;
revoke all on function private.my_profile_id() from public, anon;
grant execute on function private.my_profile_id() to authenticated;

-- Replace "self" policies to use the profile id of the signed-in user
drop policy officer_self_read on public.profiles;
create policy officer_self_read on public.profiles for select using (user_id = auth.uid());

drop policy pp_self on public.profile_positions;
create policy pp_self on public.profile_positions for select using (profile_id = private.my_profile_id());

drop policy bank_self_read on public.bank_details;
drop policy bank_self_write on public.bank_details;
drop policy bank_self_update on public.bank_details;
create policy bank_self_read on public.bank_details for select using (profile_id = private.my_profile_id());
create policy bank_self_write on public.bank_details for insert with check (profile_id = private.my_profile_id());
create policy bank_self_update on public.bank_details for update using (profile_id = private.my_profile_id());

drop policy sia_self on public.sia_licences;
create policy sia_self on public.sia_licences for select using (profile_id = private.my_profile_id());

drop policy addr_self on public.address_history;
create policy addr_self on public.address_history for select using (profile_id = private.my_profile_id());

drop policy hist_self on public.history_entries;
create policy hist_self on public.history_entries for select using (profile_id = private.my_profile_id());

-- When someone signs in for the first time, link them to their staff record by email.
-- The very first person to sign in becomes admin. Unknown emails get no profile (no access).
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  existing_id uuid;
begin
  select id into existing_id from public.profiles
   where lower(email) = lower(new.email) and user_id is null
   limit 1;

  if existing_id is not null then
    update public.profiles set user_id = new.id, updated_at = now() where id = existing_id;
  elsif not exists (select 1 from public.profiles where role = 'admin') then
    insert into public.profiles (user_id, role, first_name, last_name, email)
    values (new.id, 'admin', coalesce(split_part(new.email, '@', 1), 'Admin'), '', new.email);
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keep a vetting file row for every staff member
create or replace function private.create_vetting_file()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.vetting_files (profile_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger on_profile_created
  after insert on public.profiles
  for each row execute function private.create_vetting_file();

-- Storage bucket for staff documents (badge photos, ID, right to work, references)
insert into storage.buckets (id, name, public) values ('staff-documents', 'staff-documents', false)
on conflict (id) do nothing;

create policy staff_docs_mgr on storage.objects for all
  using (bucket_id = 'staff-documents' and private.current_role_is(array['admin','manager']::public.app_role[]))
  with check (bucket_id = 'staff-documents' and private.current_role_is(array['admin','manager']::public.app_role[]));
