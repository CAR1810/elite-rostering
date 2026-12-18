-- 2-hour "Are you still attending?" check, and instant manager alerts when an officer
-- can't make a shift, is running late, declines or asks to be released.

alter table public.shift_applications
  add column attendance_check_sent_at timestamptz,
  add column attendance_reply text check (attendance_reply in ('yes', 'late', 'no')),
  add column attendance_replied_at timestamptz,
  add column attendance_late_mins int check (attendance_late_mins between 1 and 240),
  add column attendance_note text;

-- Runs the alerts function straight away (as well as every 5 minutes), so managers hear
-- about cancellations, sickness and lateness within seconds. Sent after the change commits.
create or replace function private.run_alerts_now()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://tbxiuxwillzpiaeijxke.supabase.co/functions/v1/cron-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from private.settings where key = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
exception when others then null; -- the 5-minute run will still pick it up
end;
$$;
revoke execute on function private.run_alerts_now() from public, anon, authenticated;

-- Officer answers the 2-hour check: 'yes' (on time) or 'late' (with roughly how late).
-- "No" goes through request_release with a reason.
create or replace function public.confirm_attendance(p_shift uuid, p_reply text, p_late_mins int default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  if p_reply not in ('yes', 'late') then raise exception 'Choose an answer'; end if;
  if p_reply = 'late' and coalesce(p_late_mins, 0) not between 1 and 240 then raise exception 'Say roughly how late you will be'; end if;
  update public.shift_applications sa
     set attendance_reply = p_reply,
         attendance_replied_at = now(),
         attendance_late_mins = case when p_reply = 'late' then p_late_mins end,
         attendance_note = nullif(trim(p_note), ''),
         -- confirming attendance also accepts a booking they hadn't answered yet
         response = case when sa.response = 'pending' then 'accepted'::public.shift_response else sa.response end,
         responded_at = case when sa.response = 'pending' then now() else sa.responded_at end
    from public.shifts sh
   where sa.shift_id = p_shift and sa.profile_id = me and sh.id = sa.shift_id
     and sa.status = 'confirmed' and sa.response <> 'declined' and sa.release_requested_at is null
     and sh.status <> 'cancelled' and sh.ends_at > now();
  if not found then raise exception 'This shift can no longer be changed'; end if;
  if p_reply = 'late' then perform private.run_alerts_now(); end if;
end;
$$;
revoke execute on function public.confirm_attendance(uuid, text, int, text) from public, anon;
grant execute on function public.confirm_attendance(uuid, text, int, text) to authenticated;

-- Asking to be released also counts as a "No" to the 2-hour check, and alerts managers now.
create or replace function public.request_release(p_shift uuid, p_reason text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  if p_reason not in ('sickness', 'holiday', 'no_longer_available') then raise exception 'Choose a reason'; end if;
  update public.shift_applications sa
     set release_reason = p_reason, release_note = nullif(trim(p_note), ''), release_requested_at = now(),
         attendance_reply = case when sa.attendance_check_sent_at is not null then 'no' else sa.attendance_reply end,
         attendance_replied_at = case when sa.attendance_check_sent_at is not null then now() else sa.attendance_replied_at end
    from public.shifts sh
   where sa.shift_id = p_shift and sa.profile_id = me and sh.id = sa.shift_id
     and sa.status = 'confirmed' and sa.response <> 'declined' and sh.status <> 'cancelled' and sh.ends_at > now();
  if not found then raise exception 'This shift can no longer be changed'; end if;
  perform private.run_alerts_now();
end;
$$;

-- Declining a booked shift alerts managers now too.
create or replace function public.respond_to_shift(p_shift uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  update public.shift_applications sa
     set response = case when p_accept then 'accepted' else 'declined' end::public.shift_response,
         responded_at = now()
    from public.shifts sh
   where sa.shift_id = p_shift and sa.profile_id = me and sh.id = sa.shift_id
     and sa.status = 'confirmed' and sh.status <> 'cancelled' and sh.starts_at > now();
  if not found then raise exception 'This shift can no longer be changed'; end if;
  if not p_accept then perform private.run_alerts_now(); end if;
end;
$$;
