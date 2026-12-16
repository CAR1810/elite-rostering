-- Record every sign-in invite a manager sends, so managers can see a list.
create table public.sign_in_invites (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  sent_by     uuid references public.profiles(id) on delete set null,
  sent_at     timestamptz not null default now(),
  error       text
);
create index sign_in_invites_sent_at_idx on public.sign_in_invites (sent_at desc);
alter table public.sign_in_invites enable row level security;
create policy invites_manager on public.sign_in_invites for all
  using (private.current_role_is(array['admin','manager']::public.app_role[]))
  with check (private.current_role_is(array['admin','manager']::public.app_role[]));
