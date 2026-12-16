-- Officers may only change an application that is still 'applied' or 'withdrawn'
-- (they can't undo a manager's confirm or decline themselves).
drop policy apps_self_withdraw on public.shift_applications;
create policy apps_self_withdraw on public.shift_applications for update
  using (profile_id = private.my_profile_id() and status in ('applied', 'withdrawn'))
  with check (profile_id = private.my_profile_id() and status in ('applied', 'withdrawn'));
