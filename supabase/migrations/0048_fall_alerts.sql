-- Fall detection: the officer's phone raises the panic alarm itself when it feels a fall and they don't answer.
alter table public.panic_alerts add column fall boolean not null default false;

-- Replaced, not added beside the old one: two versions would make raise_panic(shift) ambiguous.
drop function public.raise_panic(uuid);
create or replace function public.raise_panic(p_shift uuid, p_fall boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id(); v uuid;
begin
  if not exists (
    select 1 from public.shift_applications a join public.shifts s on s.id = a.shift_id
     where a.shift_id = p_shift and a.profile_id = me and a.status = 'confirmed' and a.response <> 'declined' and s.status <> 'cancelled'
       and now() between s.starts_at - interval '1 hour' and s.ends_at + interval '4 hours'
  ) then raise exception 'The panic button only works around a shift you are booked on'; end if;
  insert into public.panic_alerts (shift_id, profile_id, fall) values (p_shift, me, coalesce(p_fall, false)) on conflict do nothing returning id into v;
  if v is null then
    select id into v from public.panic_alerts where profile_id = me and safe_at is null and closed_at is null;
  end if;
  perform private.run_alerts_now();
  return v;
end;
$$;
revoke execute on function public.raise_panic(uuid, boolean) from public, anon;
grant execute on function public.raise_panic(uuid, boolean) to authenticated;
