-- Fix: the filled/open status update needs an explicit enum cast.
create or replace function private.sync_shift_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  sid uuid := coalesce(new.shift_id, old.shift_id);
  confirmed int;
  needed int;
begin
  select count(*) into confirmed from public.shift_applications where shift_id = sid and status = 'confirmed';
  select officers_needed into needed from public.shifts where id = sid;
  update public.shifts
     set status = (case when confirmed >= needed then 'filled' else 'open' end)::public.shift_status
   where id = sid and status <> 'cancelled';
  return null;
end;
$$;
