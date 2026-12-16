-- Stage 4: timesheets. Managers can correct clock times (e.g. a missed clock-out),
-- record unpaid breaks, and approve each shift for payroll.
alter table public.attendance
  add column adjusted_in_at  timestamptz,
  add column adjusted_out_at timestamptz,
  add column adjust_reason   text,
  add column adjusted_by     uuid references public.profiles(id) on delete set null,
  add column break_minutes   integer not null default 0 check (break_minutes between 0 and 600),
  add column approved_at     timestamptz,
  add column approved_by     uuid references public.profiles(id) on delete set null;

-- Managers and admins can see bank details are needed for the payroll export; only
-- admins can read them (existing bank_admin policy), so a manager's export leaves them blank.
