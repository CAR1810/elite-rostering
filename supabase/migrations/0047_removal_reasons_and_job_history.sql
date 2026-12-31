-- Why a manager took someone off a job, and a history of each job that managers can read.
alter table public.shift_applications
  add column removal_reason text check (removal_reason in ('sickness', 'no_show', 'cancelled_late', 'other')),
  add column removal_note text,
  add constraint removal_other_needs_note check (removal_reason <> 'other' or nullif(btrim(removal_note), '') is not null);

create index audit_log_row_idx on public.audit_log ((row_id collate "C"));

-- Everything the audit log holds about one job: the job, its charge rate, its bookings and its clock times. Newest first.
-- The full audit log stays admins only. Bookings and clock times are logged as "<shift>:<staff>".
create function public.shift_history(p_shift uuid)
returns table (id bigint, at timestamptz, actor_id uuid, actor_name text, table_name text, staff_id uuid, staff_name text, action text, changes jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then raise exception 'Not allowed'; end if;
  return query
    select l.id, l.at, l.actor_id, a.first_name || ' ' || a.last_name, l.table_name,
           p.id, p.first_name || ' ' || p.last_name, l.action, l.changes
      from public.audit_log l
      left join public.profiles a on a.id = l.actor_id
      left join public.profiles p on p.id::text = nullif(split_part(l.row_id, ':', 2), '')
     where (l.row_id collate "C") >= p_shift::text and (l.row_id collate "C") < p_shift::text || ';' -- ';' is the character after ':'
       and l.table_name in ('shifts', 'shift_charges', 'shift_applications', 'attendance')
     order by l.at desc, l.id desc;
end;
$$;
revoke all on function public.shift_history(uuid) from public, anon;
grant execute on function public.shift_history(uuid) to authenticated;
