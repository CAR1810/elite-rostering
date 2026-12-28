-- Check calls: officers on shift confirm they are safe at set times, counted from the shift's start.
-- How often is set per site and copied onto its shifts. null = off; 0 on a shift = off even if the site has them.
alter table public.sites add column check_call_mins integer check (check_call_mins between 30 and 480);
alter table public.shifts add column check_call_mins integer check (check_call_mins = 0 or check_call_mins between 30 and 480);

create or replace function private.default_check_calls()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.check_call_mins is null then
    select check_call_mins into new.check_call_mins from public.sites where id = new.site_id;
  end if;
  return new;
end;
$$;
create trigger shifts_default_check_calls before insert on public.shifts
  for each row execute function private.default_check_calls();

-- Changing a site's setting updates its shifts that haven't started, except any set differently by hand.
create or replace function private.site_check_calls_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.shifts set check_call_mins = new.check_call_mins
   where site_id = new.id and starts_at > now() and check_call_mins is not distinct from old.check_call_mins;
  return null;
end;
$$;
create trigger sites_check_calls_changed after update of check_call_mins on public.sites
  for each row when (old.check_call_mins is distinct from new.check_call_mins)
  execute function private.site_check_calls_changed();

create table public.check_calls (
  shift_id    uuid not null references public.shifts(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  due_at      timestamptz not null,
  made_at     timestamptz not null default now(),
  primary key (shift_id, profile_id, due_at)
);
alter table public.check_calls enable row level security;
-- Read only: calls are recorded by make_check_call(), so nobody can add or change one afterwards.
create policy check_calls_mgr on public.check_calls for select using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy check_calls_self on public.check_calls for select using (profile_id = private.my_profile_id());

-- Every check call due from someone who has clocked in, up to when they clock out or the shift ends,
-- with when it was made (null = not made). Uses the reader's own access rules.
create view public.check_call_schedule with (security_invoker = true) as
select a.shift_id, a.profile_id, d.due_at, c.made_at, s.starts_at, s.ends_at
  from public.attendance a
  join public.shifts s on s.id = a.shift_id and s.status <> 'cancelled' and s.check_call_mins > 0
  join public.shift_applications sa on sa.shift_id = a.shift_id and sa.profile_id = a.profile_id and sa.status = 'confirmed'
  cross join lateral generate_series(s.starts_at + make_interval(mins => s.check_call_mins), s.ends_at - interval '1 second',
                                     make_interval(mins => s.check_call_mins)) as d(due_at)
  left join public.check_calls c on c.shift_id = a.shift_id and c.profile_id = a.profile_id and c.due_at = d.due_at
 where a.clock_in_at < d.due_at and (a.clock_out_at is null or a.clock_out_at > d.due_at);
revoke all on public.check_call_schedule from public, anon, authenticated;
grant select on public.check_call_schedule to authenticated;

-- Officer says they're safe. Counts for the latest check call due, which opens 10 minutes early.
-- Pressing twice is harmless. A late one alerts managers straight away that the officer is safe.
create or replace function public.make_check_call(p_shift uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id(); d timestamptz;
begin
  select due_at into d from public.check_call_schedule
   where shift_id = p_shift and profile_id = me and due_at <= now() + interval '10 minutes' and ends_at > now()
   order by due_at desc limit 1;
  if d is null then raise exception 'No check call is due on this shift'; end if;
  insert into public.check_calls (shift_id, profile_id, due_at) values (p_shift, me, d) on conflict do nothing;
  if found and now() > d + interval '10 minutes' then perform private.run_alerts_now(); end if;
  return d;
end;
$$;
revoke execute on function public.make_check_call(uuid) from public, anon;
grant execute on function public.make_check_call(uuid) to authenticated;
