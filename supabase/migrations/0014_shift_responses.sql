-- Officers accept or decline shifts they've been assigned, and can ask to be released.
create type public.shift_response as enum ('pending', 'accepted', 'declined');

alter table public.shift_applications
  add column response public.shift_response not null default 'accepted',
  add column responded_at timestamptz,
  add column release_reason text check (release_reason in ('sickness', 'holiday', 'no_longer_available')),
  add column release_note text,
  add column release_requested_at timestamptz;

-- A declined assignment no longer counts towards filling the shift.
create or replace function private.sync_shift_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  sid uuid := coalesce(new.shift_id, old.shift_id);
  confirmed int;
  needed int;
begin
  select count(*) into confirmed from public.shift_applications
   where shift_id = sid and status = 'confirmed' and response <> 'declined';
  select officers_needed into needed from public.shifts where id = sid;
  update public.shifts
     set status = (case when confirmed >= needed then 'filled' else 'open' end)::public.shift_status
   where id = sid and status <> 'cancelled';
  return null;
end;
$$;

-- Officer accepts or declines a shift they were booked on (before it starts).
create or replace function public.respond_to_shift(p_shift uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  update public.shift_applications sa
     set response = case when p_accept then 'accepted' else 'declined' end::public.shift_response,
         responded_at = now()
    from public.shifts sh
   where sa.shift_id = p_shift and sa.profile_id = me and sh.id = sa.shift_id
     and sa.status = 'confirmed' and sh.status <> 'cancelled' and sh.starts_at > now();
  if not found then raise exception 'This shift can no longer be changed'; end if;
end;
$$;

-- Officer asks to be released from a booked shift.
create or replace function public.request_release(p_shift uuid, p_reason text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  if p_reason not in ('sickness', 'holiday', 'no_longer_available') then raise exception 'Choose a reason'; end if;
  update public.shift_applications sa
     set release_reason = p_reason, release_note = nullif(trim(p_note), ''), release_requested_at = now()
    from public.shifts sh
   where sa.shift_id = p_shift and sa.profile_id = me and sh.id = sa.shift_id
     and sa.status = 'confirmed' and sa.response <> 'declined' and sh.status <> 'cancelled' and sh.ends_at > now();
  if not found then raise exception 'This shift can no longer be changed'; end if;
end;
$$;

revoke execute on function public.respond_to_shift(uuid, boolean) from public, anon;
revoke execute on function public.request_release(uuid, text, text) from public, anon;
grant execute on function public.respond_to_shift(uuid, boolean) to authenticated;
grant execute on function public.request_release(uuid, text, text) to authenticated;

-- Existing manual assignments haven't been answered yet.
update public.shift_applications set response = 'pending' where assigned_manually and status = 'confirmed';
