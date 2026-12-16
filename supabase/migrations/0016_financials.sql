-- Financials: what each site is charged and paid, per role. Kept in their own
-- tables, readable only by managers and admins, so officers never see charge rates.
create table public.site_rates (
  id           uuid primary key default gen_random_uuid(),
  site_id      uuid not null references public.sites(id) on delete cascade,
  position_id  uuid references public.positions(id) on delete cascade,  -- null = any role at this site
  charge_rate  numeric(7,2) check (charge_rate >= 0),
  pay_rate     numeric(7,2) check (pay_rate >= 0),
  updated_at   timestamptz not null default now()
);
create unique index site_rates_site_pos_idx on public.site_rates (site_id, coalesce(position_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.shift_charges (
  shift_id     uuid primary key references public.shifts(id) on delete cascade,
  charge_rate  numeric(7,2) check (charge_rate >= 0)
);

alter table public.site_rates enable row level security;
alter table public.shift_charges enable row level security;
create policy site_rates_mgr on public.site_rates for all
  using (private.current_role_is(array['admin','manager']::public.app_role[]))
  with check (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy shift_charges_mgr on public.shift_charges for all
  using (private.current_role_is(array['admin','manager']::public.app_role[]))
  with check (private.current_role_is(array['admin','manager']::public.app_role[]));

-- New shifts take the site's rates for that role (or the site's general rate)
-- when no pay rate is entered, and always record the charge rate.
create or replace function private.apply_site_rates()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select charge_rate, pay_rate into r from public.site_rates
   where site_id = new.site_id and (position_id = new.position_id or position_id is null)
   order by position_id nulls last limit 1;
  if tg_op = 'INSERT' then
    if new.hourly_rate is null and r.pay_rate is not null then
      update public.shifts set hourly_rate = r.pay_rate where id = new.id;
    end if;
    insert into public.shift_charges (shift_id, charge_rate) values (new.id, r.charge_rate)
      on conflict (shift_id) do nothing;
  end if;
  return null;
end;
$$;
create trigger shifts_apply_site_rates after insert on public.shifts
  for each row execute function private.apply_site_rates();

-- Existing shifts get an empty charge record so managers can fill it in.
insert into public.shift_charges (shift_id) select id from public.shifts on conflict do nothing;
