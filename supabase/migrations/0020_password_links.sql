-- Email + password sign-in. New staff can only get a login through a link a
-- manager creates (invite), and the same kind of link lets a manager reset
-- someone's password. Links work once, for 7 days. Only a hash of the token is
-- stored, so nobody reading the table can use a link.
create table public.password_links (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  token_hash  text not null unique,
  kind        text not null check (kind in ('invite', 'reset')),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  used_at     timestamptz
);
create index password_links_profile_idx on public.password_links (profile_id, created_at desc);
alter table public.password_links enable row level security;
create policy password_links_manager_read on public.password_links for select
  using (private.current_role_is(array['admin','manager']::public.app_role[]));

-- Sign-in invites list now also shows links (not only emails)
alter table public.sign_in_invites add column method text not null default 'email' check (method in ('email', 'link'));

-- Managers call this to make a link. Returns the raw token once; any earlier
-- unused link for the same person stops working.
create or replace function public.create_password_link(p_profile_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := private.my_profile_id();
  p record;
  tok text;
begin
  if not private.current_role_is(array['admin','manager']::public.app_role[]) then
    raise exception 'Only managers can create sign-in links';
  end if;
  select id, email, user_id, active into p from public.profiles where id = p_profile_id;
  if p.id is null then raise exception 'Staff member not found'; end if;
  if p.email is null then raise exception 'Add an email address to their details first'; end if;
  if not p.active then raise exception 'This staff member is inactive'; end if;

  update public.password_links set used_at = now()
   where profile_id = p_profile_id and used_at is null;

  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.password_links (profile_id, token_hash, kind, created_by)
  values (p_profile_id, encode(sha256(convert_to(tok, 'UTF8')), 'hex'),
          case when p.user_id is null then 'invite' else 'reset' end, me);
  insert into public.sign_in_invites (profile_id, sent_by, method) values (p_profile_id, me, 'link');
  return tok;
end;
$$;
revoke all on function public.create_password_link(uuid) from public, anon;
grant execute on function public.create_password_link(uuid) to authenticated;
