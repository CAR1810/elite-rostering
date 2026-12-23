-- Details clients ask for about staff: NI number, passport and next of kin.
-- Same access as the rest of the staff record: managers and admins, plus each
-- person for their own details.
create table public.staff_identity (
  profile_id          uuid primary key references public.profiles(id) on delete cascade,
  ni_number           text check (ni_number ~ '^[A-Z]{2}[0-9]{6}[A-D]$'),
  passport_number     text check (passport_number ~ '^[A-Z0-9]{5,20}$'),
  passport_expires_on date,
  passport_country    text,
  nok_name            text,
  nok_relationship    text,
  nok_phone           text,
  nok_address         text,
  updated_at          timestamptz not null default now()
);

alter table public.staff_identity enable row level security;
create policy identity_mgr on public.staff_identity for all
  using (private.current_role_is(array['admin','manager']::public.app_role[]))
  with check (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy identity_self_read on public.staff_identity for select using (profile_id = private.my_profile_id());
create policy identity_self_insert on public.staff_identity for insert with check (profile_id = private.my_profile_id());
create policy identity_self_update on public.staff_identity for update
  using (profile_id = private.my_profile_id()) with check (profile_id = private.my_profile_id());

-- Audit changes, but keep the values themselves out of the log (as for bank details).
create or replace function private.audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  old_j jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_j jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  diff  jsonb := '{}'::jsonb;
  k     text;
  rid   text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(new_j) loop
      if k not in ('updated_at') and (old_j -> k) is distinct from (new_j -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(old_j -> k, new_j -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then return null; end if;
  elsif tg_op = 'INSERT' then diff := new_j;
  else diff := old_j;
  end if;
  if tg_table_name in ('bank_details', 'staff_identity') then
    diff := (select coalesce(jsonb_object_agg(key, '"(hidden)"'::jsonb), '{}') from jsonb_each(diff));
  end if;
  rid := coalesce(new_j ->> 'id', old_j ->> 'id',
                  concat_ws(':', coalesce(new_j, old_j) ->> 'shift_id', coalesce(new_j, old_j) ->> 'profile_id'));
  insert into public.audit_log (actor_id, table_name, row_id, action, changes)
  values (private.my_profile_id(), tg_table_name, rid, lower(tg_op), diff);
  return null;
end;
$$;
create trigger audit_staff_identity after insert or update or delete on public.staff_identity
  for each row execute function private.audit();

-- Every staff information report is logged: who ran it, for which client, whose
-- details and which ones. The report is not produced if this fails.
create or replace function public.log_staff_report(p_client text, p_fields text[], p_staff uuid[], p_format text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then
    raise exception 'Only managers can run staff reports';
  end if;
  if coalesce(trim(p_client), '') = '' then raise exception 'Say who the report is for'; end if;
  if coalesce(cardinality(p_fields), 0) = 0 or coalesce(cardinality(p_staff), 0) = 0 then
    raise exception 'Choose at least one person and one detail';
  end if;
  insert into public.audit_log (actor_id, table_name, action, changes)
  values (private.my_profile_id(), 'staff_reports', 'export',
          jsonb_build_object('client', trim(p_client), 'format', p_format, 'fields', to_jsonb(p_fields), 'staff', to_jsonb(p_staff)));
end;
$$;
revoke all on function public.log_staff_report(text, text[], uuid[], text) from public, anon;
grant execute on function public.log_staff_report(text, text[], uuid[], text) to authenticated;
