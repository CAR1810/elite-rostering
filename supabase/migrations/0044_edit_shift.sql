-- Change a shift that's already on the rota, all or nothing. Moving it (date, times, site or role) rechecks everyone booked:
-- if that newly breaks a booking rule for someone, nothing is saved until the manager gives a reason, which is kept on the booking.
-- Booked staff keep their place but are asked to accept again, and the reminders and 2-hour check start afresh.
create function public.edit_shift(p_shift uuid, p_site uuid, p_position uuid, p_starts timestamptz, p_ends timestamptz,
  p_needed int, p_notes text, p_event_name text, p_job_type text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  old public.shifts; new_status public.shift_status;
  moved boolean; booked uuid[]; broken jsonb := '[]'; before jsonb := '{}'; found_issues text[];
  reason text := nullif(btrim(p_reason), ''); r record;
  was record; now_ record; -- the old and new site's usual settings and rates
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then raise exception 'Not allowed'; end if;
  select * into old from public.shifts where id = p_shift for update;
  if not found then raise exception 'This shift no longer exists.'; end if;
  if old.status = 'cancelled' then raise exception 'This shift was cancelled, so it can''t be changed.'; end if;
  if p_ends <= p_starts then raise exception 'The end must be after the start.'; end if;

  if (p_site, p_position, p_starts) is distinct from (old.site_id, old.position_id, old.starts_at) then
    if exists (select 1 from public.attendance where shift_id = p_shift) then
      raise exception 'Someone has already clocked in, so the date, start time, site and role can''t be changed.';
    end if;
    if p_starts <> old.starts_at and p_starts <= now() then raise exception 'That start time has already passed. Choose a later one.'; end if;
  end if;
  if p_ends <> old.ends_at and exists (select 1 from public.attendance where shift_id = p_shift and approved_at is not null) then
    raise exception 'A timesheet for this shift has been approved, so its times can''t be changed.';
  end if;
  moved := (p_site, p_position, p_starts, p_ends) is distinct from (old.site_id, old.position_id, old.starts_at, old.ends_at);

  select coalesce(array_agg(profile_id), '{}') into booked from public.shift_applications
   where shift_id = p_shift and status = 'confirmed' and response <> 'declined';
  if p_needed < cardinality(booked) then
    raise exception '% staff are booked. Remove someone from the shift before lowering the number needed.', cardinality(booked);
  end if;

  if moved then
    for r in select unnest(booked) as id loop
      before := before || jsonb_build_object(r.id, to_jsonb(public.eligibility_issues(p_shift, r.id)));
    end loop;
  end if;

  update public.shifts set site_id = p_site, position_id = p_position, starts_at = p_starts, ends_at = p_ends,
         officers_needed = p_needed, notes = p_notes, event_name = p_event_name, job_type = p_job_type,
         status = case when cardinality(booked) >= p_needed then 'filled' else 'open' end::public.shift_status
   where id = p_shift returning status into new_status;
  -- An event is one name over several start times
  if p_event_name is distinct from old.event_name then
    update public.shifts set event_name = p_event_name where event_id = old.event_id and id <> p_shift;
  end if;

  -- New site or role: settings still at the old site's usual ones become the new site's; any set by hand stay
  if (p_site, p_position) is distinct from (old.site_id, old.position_id) then
    select si.uniform, si.check_call_mins, case when po.requires_sia then si.patrol_every_mins end as patrol, ra.pay_rate, ra.charge_rate into was
      from public.sites si join public.positions po on po.id = old.position_id
      left join lateral (select * from public.site_rates where site_id = si.id and (position_id = po.id or position_id is null) order by position_id nulls last limit 1) ra on true
     where si.id = old.site_id;
    select si.uniform, si.check_call_mins, case when po.requires_sia then si.patrol_every_mins end as patrol, ra.pay_rate, ra.charge_rate into now_
      from public.sites si join public.positions po on po.id = p_position
      left join lateral (select * from public.site_rates where site_id = si.id and (position_id = po.id or position_id is null) order by position_id nulls last limit 1) ra on true
     where si.id = p_site;
    update public.shifts set
        uniform = case when uniform is not distinct from was.uniform then now_.uniform else uniform end,
        check_call_mins = case when check_call_mins is not distinct from was.check_call_mins then now_.check_call_mins else check_call_mins end,
        patrol_every_mins = case when patrol_every_mins is not distinct from was.patrol then now_.patrol else patrol_every_mins end,
        hourly_rate = case when hourly_rate is not distinct from was.pay_rate then now_.pay_rate else hourly_rate end
     where id = p_shift;
    update public.shift_charges set charge_rate = now_.charge_rate where shift_id = p_shift and charge_rate is not distinct from was.charge_rate;
  end if;

  if moved then
    for r in select p.id, p.first_name || ' ' || p.last_name as name from public.profiles p where p.id = any(booked) order by name loop
      -- Only what this change causes: anything there before was already accepted by a manager
      select coalesce(array_agg(i), '{}') into found_issues from unnest(public.eligibility_issues(p_shift, r.id)) i
       where not (before -> r.id::text) ? i;
      if found_issues <> '{}' then
        broken := broken || jsonb_build_object('name', r.name, 'issues', to_jsonb(found_issues));
        update public.shift_applications
           set override_reason = concat_ws(' · ', override_reason, format('%s [Overrode: %s]', reason, array_to_string(found_issues, '; ')))
         where shift_id = p_shift and profile_id = r.id;
      end if;
    end loop;
    if broken <> '[]' and reason is null then
      raise exception 'Give a reason to keep staff who don''t meet the rules' using hint = 'needs_reason', detail = broken::text; -- undoes everything above
    end if;

    if p_starts > now() then
      update public.shift_applications
         set response = 'pending', responded_at = null, decided_at = now(), last_chased_at = null, chase_count = 0,
             attendance_check_sent_at = null, attendance_reply = null, attendance_replied_at = null, attendance_late_mins = null, attendance_note = null
       where shift_id = p_shift and profile_id = any(booked);
      -- These alerts go out once per shift, so let them go out again for the new time
      delete from private.alerts_sent where key = 'unfilled:' || p_shift or key like 'late:' || p_shift || ':%';
    end if;
  end if;

  return jsonb_build_object('moved', moved, 'ask_again', moved and p_starts > now(), 'now_filled', new_status = 'filled' and old.status <> 'filled');
end;
$$;
revoke all on function public.edit_shift(uuid, uuid, uuid, timestamptz, timestamptz, int, text, text, text, text) from public, anon;
grant execute on function public.edit_shift(uuid, uuid, uuid, timestamptz, timestamptz, int, text, text, text, text) to authenticated;
