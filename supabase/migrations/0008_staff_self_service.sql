-- Staff can enter and upload their own information. Managers verify it.

alter table public.profiles add column photo_path text;
alter table public.staff_certificates add column file_path text;
alter table public.sia_licences add column badge_back_path text;
alter table public.vetting_files add column rtw_document_paths text[] not null default '{}';
alter table public.vetting_files add column declaration_name text;
alter table public.vetting_files add column submitted_on date;

-- Officers may edit their own profile, but not their access level, pay, status or notes.
create or replace function private.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then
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
create trigger protect_profile_fields before update on public.profiles
  for each row execute function private.protect_profile_fields();

create policy officer_self_update on public.profiles for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- SIA licences: officers add their own; only unverified ones can be changed or removed by them.
create policy sia_self_insert on public.sia_licences for insert
  with check (profile_id = private.my_profile_id() and verified_on is null and verified_by is null);
create policy sia_self_update on public.sia_licences for update
  using (profile_id = private.my_profile_id() and verified_on is null)
  with check (profile_id = private.my_profile_id() and verified_on is null and verified_by is null);
create policy sia_self_delete on public.sia_licences for delete
  using (profile_id = private.my_profile_id() and verified_on is null);

-- Address and employment history: officers manage their own.
create policy addr_self_write on public.address_history for insert with check (profile_id = private.my_profile_id());
create policy addr_self_update on public.address_history for update using (profile_id = private.my_profile_id()) with check (profile_id = private.my_profile_id());
create policy addr_self_delete on public.address_history for delete using (profile_id = private.my_profile_id());
create policy hist_self_write on public.history_entries for insert with check (profile_id = private.my_profile_id());
create policy hist_self_update on public.history_entries for update using (profile_id = private.my_profile_id()) with check (profile_id = private.my_profile_id());
create policy hist_self_delete on public.history_entries for delete using (profile_id = private.my_profile_id());

-- Certificates: officers add their own.
create policy certs_self_insert on public.staff_certificates for insert with check (profile_id = private.my_profile_id());
create policy certs_self_delete on public.staff_certificates for delete using (profile_id = private.my_profile_id());

-- Every history entry gets a reference request automatically.
create or replace function private.create_reference_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'gap' then
    insert into public.reference_requests (history_entry_id) values (new.id);
  end if;
  return new;
end;
$$;
create trigger on_history_created after insert on public.history_entries
  for each row execute function private.create_reference_request();

-- Officers add documents and sign declarations through these functions only.
create or replace function public.add_my_document(kind text, path text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  if me is null or split_part(path, '/', 1) <> me::text then raise exception 'Not allowed'; end if;
  if kind = 'id' then
    update public.vetting_files set id_document_paths = array_append(id_document_paths, path) where profile_id = me;
  elsif kind = 'address' then
    update public.vetting_files set proof_of_address_paths = array_append(proof_of_address_paths, path) where profile_id = me;
  elsif kind = 'rtw' then
    update public.vetting_files set rtw_document_paths = array_append(rtw_document_paths, path) where profile_id = me;
  else
    raise exception 'Unknown document type';
  end if;
end;
$$;

create or replace function public.set_my_share_code(code text)
returns void language sql security definer set search_path = public as $$
  update public.vetting_files set rtw_share_code = upper(regexp_replace(code, '\s', '', 'g')) where profile_id = private.my_profile_id();
$$;

create or replace function public.sign_my_declarations(full_name text, convictions text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(full_name), '') = '' then raise exception 'Type your full name to sign'; end if;
  update public.vetting_files
     set consent_signed_on = current_date,
         declaration_signed_on = current_date,
         declaration_name = trim(full_name),
         convictions_declared = nullif(trim(convictions), ''),
         submitted_on = current_date,
         status = case when status = 'not_started' then 'in_progress' else status end
   where profile_id = private.my_profile_id();
end;
$$;

create or replace function public.my_vetting()
returns table (id_docs int, address_docs int, rtw_docs int, rtw_share_code text, declaration_signed_on date, status public.vetting_status)
language sql stable security definer set search_path = public as $$
  select coalesce(array_length(id_document_paths, 1), 0), coalesce(array_length(proof_of_address_paths, 1), 0),
         coalesce(array_length(rtw_document_paths, 1), 0), rtw_share_code, declaration_signed_on, status
  from public.vetting_files where profile_id = private.my_profile_id();
$$;

revoke all on function public.add_my_document(text, text) from public, anon;
revoke all on function public.set_my_share_code(text) from public, anon;
revoke all on function public.sign_my_declarations(text, text) from public, anon;
revoke all on function public.my_vetting() from public, anon;
grant execute on function public.add_my_document(text, text) to authenticated;
grant execute on function public.set_my_share_code(text) to authenticated;
grant execute on function public.sign_my_declarations(text, text) to authenticated;
grant execute on function public.my_vetting() to authenticated;

-- Storage: officers upload to and read from their own folder (<profile id>/...).
create policy staff_docs_self_insert on storage.objects for insert
  with check (bucket_id = 'staff-documents' and (storage.foldername(name))[1] = private.my_profile_id()::text);
create policy staff_docs_self_read on storage.objects for select
  using (bucket_id = 'staff-documents' and (storage.foldername(name))[1] = private.my_profile_id()::text);
