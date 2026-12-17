-- Group several shifts (e.g. a festival with different start times and roles) as one event.
alter table public.shifts add column event_id uuid, add column event_name text;
create index shifts_event_idx on public.shifts (event_id) where event_id is not null;
