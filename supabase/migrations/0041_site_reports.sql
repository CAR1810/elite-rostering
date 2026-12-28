-- Every site report made for a client is logged: who made it, for which site and dates, and
-- which incident reports it included. The report is not produced if this fails.
create or replace function public.log_site_report(p_site uuid, p_from date, p_to date, p_incidents integer[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(private.current_role_is(array['admin','manager']::public.app_role[]), false) then
    raise exception 'Only managers can make site reports';
  end if;
  insert into public.audit_log (actor_id, table_name, action, changes)
  select private.my_profile_id(), 'site_reports', 'export',
         jsonb_build_object('site', s.name, 'client', c.name, 'from', p_from, 'to', p_to, 'incidents', to_jsonb(p_incidents))
    from public.sites s left join public.clients c on c.id = s.client_id where s.id = p_site;
  if not found then raise exception 'Site not found'; end if;
end;
$$;
revoke all on function public.log_site_report(uuid, date, date, integer[]) from public, anon;
grant execute on function public.log_site_report(uuid, date, date, integer[]) to authenticated;
