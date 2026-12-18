-- Chasing staff who haven't accepted or declined a shift they were booked on.
-- Managers can send a reminder by hand; cron-alerts also chases automatically.
alter table public.shift_applications
  add column last_chased_at timestamptz,
  add column chase_count int not null default 0;
