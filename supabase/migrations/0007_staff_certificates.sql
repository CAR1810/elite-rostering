-- Training and other certificates (first aid, ACT, etc.) with expiry dates.
create table public.staff_certificates (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  name        text not null,
  issued_on   date,
  expires_on  date,
  reference   text,
  created_at  timestamptz not null default now()
);
alter table public.staff_certificates enable row level security;
create policy certs_mgr on public.staff_certificates for all using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy certs_self on public.staff_certificates for select using (profile_id = private.my_profile_id());
