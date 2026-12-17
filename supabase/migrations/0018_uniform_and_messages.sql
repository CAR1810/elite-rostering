-- Uniform: a default per site, copied onto new shifts unless the shift says otherwise.
alter table public.sites add column uniform text;
alter table public.shifts add column uniform text;

create or replace function private.default_uniform()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.uniform is null or btrim(new.uniform) = '' then
    select uniform into new.uniform from public.sites where id = new.site_id;
  end if;
  return new;
end;
$$;
create trigger shifts_default_uniform before insert on public.shifts
  for each row execute function private.default_uniform();

-- Messaging: one conversation per staff member, between them and the office.
create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,  -- whose conversation
  sender_id   uuid references public.profiles(id) on delete set null,
  body        text not null check (length(btrim(body)) between 1 and 4000),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index messages_thread_idx on public.messages (profile_id, created_at desc);
alter table public.messages enable row level security;
create policy messages_mgr on public.messages for all
  using (private.current_role_is(array['admin','manager']::public.app_role[]))
  with check (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy messages_self_read on public.messages for select using (profile_id = private.my_profile_id());
create policy messages_self_send on public.messages for insert
  with check (profile_id = private.my_profile_id() and sender_id = private.my_profile_id());

-- Mark the other side's messages in a conversation as read.
create or replace function public.mark_thread_read(p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  if private.current_role_is(array['admin','manager']::public.app_role[]) then
    update public.messages set read_at = now() where profile_id = p_profile and sender_id = p_profile and read_at is null;
  elsif p_profile = me then
    update public.messages set read_at = now() where profile_id = me and sender_id is distinct from me and read_at is null;
  end if;
end;
$$;
revoke execute on function public.mark_thread_read(uuid) from public, anon;
grant execute on function public.mark_thread_read(uuid) to authenticated;
