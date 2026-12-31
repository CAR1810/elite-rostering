-- When each person first saw a shift on their phone. If they're then booked on it, or the booking moves
-- (decided_at changes), it becomes when they saw the booking.
alter table public.shift_offers add column seen_at timestamptz;
-- Offers sent before this existed: we can't say whether those were seen
alter table public.shift_offers add column seen_tracked boolean not null default false;
alter table public.shift_offers alter column seen_tracked set default true;

create function public.mark_shift_seen(p_shift uuid)
returns void language sql security definer set search_path = public as $$
  update public.shift_offers o set seen_at = now()
   where o.shift_id = p_shift and o.profile_id = private.my_profile_id()
     and (o.seen_at is null or o.seen_at < (
       select a.decided_at from public.shift_applications a
        where a.shift_id = o.shift_id and a.profile_id = o.profile_id and a.status = 'confirmed'));
$$;
revoke all on function public.mark_shift_seen(uuid) from public, anon;
grant execute on function public.mark_shift_seen(uuid) to authenticated;
