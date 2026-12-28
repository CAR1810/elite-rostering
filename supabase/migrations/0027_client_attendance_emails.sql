-- Emails to a client when an officer clocks in at their site or says they're running late.
-- Off for every client until a manager ticks it. cron-alerts sends the emails.
alter table public.clients add column attendance_emails boolean not null default false;

-- Run the alerts straight after a clock-in for those clients, instead of waiting up to 5 minutes.
create function private.clock_in_client_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.shifts sh join public.sites si on si.id = sh.site_id join public.clients c on c.id = si.client_id
             where sh.id = new.shift_id and c.attendance_emails) then
    perform private.run_alerts_now();
  end if;
  return new;
end;
$$;
revoke execute on function private.clock_in_client_email() from public, anon, authenticated;

create trigger client_email_on_clock_in after insert or update of clock_in_at on public.attendance
  for each row when (new.clock_in_at is not null and new.clock_in_photo_path is not null)
  execute function private.clock_in_client_email();
