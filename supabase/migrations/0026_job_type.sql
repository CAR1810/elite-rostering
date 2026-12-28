-- Job type (retail, pub or club, festival...): a usual one per site, and the actual one on each shift.
-- The list of choices lives in src/lib/jobType.ts.
alter table public.sites add column job_type text;
alter table public.shifts add column job_type text;
