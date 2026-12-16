-- Stage 1: foundations
-- Staff, roles, SIA licences, BS 7858 vetting files, clients and sites.
-- Draft, not yet applied. Target: Supabase Postgres (London region), RLS on every table.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- Profiles and roles
-- ---------------------------------------------------------------
create type app_role as enum ('admin', 'manager', 'officer');

create table profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  role          app_role not null default 'officer',
  first_name    text not null,
  last_name     text not null,
  previous_names text[] not null default '{}',
  date_of_birth date,
  email         text,
  phone         text,
  postcode      text,
  notes         text,
  active        boolean not null default true,
  default_hourly_rate numeric(6,2),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Job roles an officer can work (Door Supervisor, CCTV, Cleaner...)
create table positions (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,
  requires_sia  boolean not null default true,
  sia_licence_type text            -- e.g. 'Door Supervisor', 'CCTV'
);

create table profile_positions (
  profile_id    uuid references profiles(id) on delete cascade,
  position_id   uuid references positions(id) on delete cascade,
  primary key (profile_id, position_id)
);

-- Bank details: admin-only table, kept apart from profiles.
create table bank_details (
  profile_id     uuid primary key references profiles(id) on delete cascade,
  account_number text check (account_number ~ '^[0-9]{8}$'),
  sort_code      text check (sort_code ~ '^[0-9]{6}$'),   -- stored as 6 digits
  account_name   text,
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- SIA licences
-- ---------------------------------------------------------------
create table sia_licences (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references profiles(id) on delete cascade,
  licence_number text not null check (licence_number ~ '^[0-9]{16}$'),
  licence_type   text not null,
  expires_on     date not null,
  badge_photo_path text,               -- Supabase Storage path
  verified_on    date,                 -- checked on SIA register
  verified_by    uuid references profiles(id),
  created_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- BS 7858 vetting file
-- ---------------------------------------------------------------
create type vetting_status as enum ('not_started', 'in_progress', 'conditional', 'complete', 'failed');

create table vetting_files (
  profile_id            uuid primary key references profiles(id) on delete cascade,
  status                vetting_status not null default 'not_started',
  -- identity
  id_document_type      text,
  id_document_paths     text[] not null default '{}',
  proof_of_address_paths text[] not null default '{}',
  -- right to work
  rtw_document_type     text,
  rtw_share_code        text,
  rtw_checked_on        date,
  rtw_checked_by        uuid references profiles(id),
  rtw_expires_on        date,
  -- criminal record
  dbs_certificate_number text,
  dbs_issued_on         date,
  dbs_result            text,
  convictions_declared  text,
  -- financial
  financial_checked_on  date,
  financial_result      text,
  financial_reviewed_by uuid references profiles(id),
  -- sanctions / PEP
  sanctions_checked_on  date,
  sanctions_result      text,
  -- signed forms
  consent_signed_on     date,
  declaration_signed_on date,
  -- interview
  interview_on          date,
  interviewer_id        uuid references profiles(id),
  interview_notes       text,
  -- sign-off
  approved_by           uuid references profiles(id),
  approved_on           date,
  conditional_until     date,
  last_rescreened_on    date,
  delete_after          date,
  updated_at            timestamptz not null default now()
);

create table address_history (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references profiles(id) on delete cascade,
  address     text not null,
  postcode    text,
  from_date   date not null,
  to_date     date                       -- null = current
);

create type history_kind as enum ('employment', 'education', 'self_employed', 'gap');

create table history_entries (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references profiles(id) on delete cascade,
  kind          history_kind not null,
  organisation  text,
  job_title     text,
  from_date     date not null,
  to_date       date,
  reason_for_leaving text,
  gap_explanation text,
  referee_name  text,
  referee_email text,
  referee_phone text
);

-- Reference requests the platform emails out and chases
create type reference_status as enum ('to_send', 'sent', 'chased', 'received', 'unable_to_verify');

create table reference_requests (
  id              uuid primary key default gen_random_uuid(),
  history_entry_id uuid not null references history_entries(id) on delete cascade,
  status          reference_status not null default 'to_send',
  sent_at         timestamptz,
  last_chased_at  timestamptz,
  received_at     timestamptz,
  response_notes  text,
  evidence_paths  text[] not null default '{}'
);

-- ---------------------------------------------------------------
-- Clients and sites
-- ---------------------------------------------------------------
create table clients (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  contact_name text,
  contact_email text,
  contact_phone text,
  active      boolean not null default true
);

create table sites (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references clients(id) on delete cascade,
  name          text not null,
  address       text not null,
  postcode      text,
  latitude      double precision,
  longitude     double precision,
  clock_radius_m integer not null default 200,
  instructions  text,
  default_position_id uuid references positions(id),
  active        boolean not null default true
);

-- ---------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------
create table audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid references profiles(id),
  table_name  text not null,
  row_id      text,
  action      text not null,
  changes     jsonb,
  at          timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Helpers and row-level security
-- ---------------------------------------------------------------
create or replace function current_role_is(roles app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = any(roles));
$$;

alter table profiles           enable row level security;
alter table positions          enable row level security;
alter table profile_positions  enable row level security;
alter table bank_details       enable row level security;
alter table sia_licences       enable row level security;
alter table vetting_files      enable row level security;
alter table address_history    enable row level security;
alter table history_entries    enable row level security;
alter table reference_requests enable row level security;
alter table clients            enable row level security;
alter table sites              enable row level security;
alter table audit_log          enable row level security;

-- Managers and admins: full access to operational data
create policy staff_mgr_all on profiles for all
  using (current_role_is(array['admin','manager']::app_role[]));
create policy officer_self_read on profiles for select
  using (id = auth.uid());

create policy positions_read on positions for select using (auth.uid() is not null);
create policy positions_mgr on positions for all using (current_role_is(array['admin','manager']::app_role[]));

create policy pp_mgr on profile_positions for all using (current_role_is(array['admin','manager']::app_role[]));
create policy pp_self on profile_positions for select using (profile_id = auth.uid());

-- Bank details: admins only; officers can view and update their own
create policy bank_admin on bank_details for all using (current_role_is(array['admin']::app_role[]));
create policy bank_self_read on bank_details for select using (profile_id = auth.uid());
create policy bank_self_write on bank_details for insert with check (profile_id = auth.uid());
create policy bank_self_update on bank_details for update using (profile_id = auth.uid());

create policy sia_mgr on sia_licences for all using (current_role_is(array['admin','manager']::app_role[]));
create policy sia_self on sia_licences for select using (profile_id = auth.uid());

-- Vetting: managers and admins only
create policy vet_mgr on vetting_files for all using (current_role_is(array['admin','manager']::app_role[]));
create policy addr_mgr on address_history for all using (current_role_is(array['admin','manager']::app_role[]));
create policy addr_self on address_history for select using (profile_id = auth.uid());
create policy hist_mgr on history_entries for all using (current_role_is(array['admin','manager']::app_role[]));
create policy hist_self on history_entries for select using (profile_id = auth.uid());
create policy ref_mgr on reference_requests for all using (current_role_is(array['admin','manager']::app_role[]));

create policy clients_mgr on clients for all using (current_role_is(array['admin','manager']::app_role[]));
create policy sites_mgr on sites for all using (current_role_is(array['admin','manager']::app_role[]));

create policy audit_admin_read on audit_log for select using (current_role_is(array['admin']::app_role[]));

-- Seed positions seen in the Ubeya payroll report
insert into positions (name, requires_sia, sia_licence_type) values
  ('Door Supervisor', true, 'Door Supervisor'),
  ('Security Guard', true, 'Security Guard'),
  ('CCTV Operator', true, 'Public Space Surveillance (CCTV)'),
  ('Cleaner', false, null);
