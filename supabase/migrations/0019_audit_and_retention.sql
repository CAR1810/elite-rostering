-- Audit log: record who changed what on the important tables. Bank details are
-- logged as "changed" without the values. Only admins can read the log.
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
  if tg_table_name = 'bank_details' then
    diff := (select coalesce(jsonb_object_agg(key, '"(hidden)"'::jsonb), '{}') from jsonb_each(diff));
  end if;
  rid := coalesce(new_j ->> 'id', old_j ->> 'id',
                  concat_ws(':', coalesce(new_j, old_j) ->> 'shift_id', coalesce(new_j, old_j) ->> 'profile_id'));
  insert into public.audit_log (actor_id, table_name, row_id, action, changes)
  values (private.my_profile_id(), tg_table_name, rid, lower(tg_op), diff);
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles','bank_details','sia_licences','vetting_files','staff_certificates',
                           'shifts','shift_applications','attendance','clients','sites','site_rates','shift_charges']
  loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function private.audit()', t);
  end loop;
end $$;

create index audit_log_at_idx on public.audit_log (at desc);

-- Clock-in photos older than 12 months are deleted by the cron-alerts function (once a night).
