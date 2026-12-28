-- Patrols: a site has checkpoints, each with a printed QR code. Officers on shift scan them, and every
-- checkpoint is expected once per round. A round is patrol_every_mins long, counted from the shift's start.

-- sites: null = no patrols. shifts: copied from the site when posted; 0 = turned off for that shift.
alter table public.sites  add column patrol_every_mins integer check (patrol_every_mins >= 15);
alter table public.shifts add column patrol_every_mins integer check (patrol_every_mins = 0 or patrol_every_mins >= 15);

create table public.site_checkpoints (
  id          uuid primary key default gen_random_uuid(),
  site_id     uuid not null references public.sites(id) on delete cascade,
  seq         bigint generated always as identity,   -- walking order: the order they were added
  name        text not null check (length(btrim(name)) between 1 and 80),
  created_at  timestamptz not null default now(),
  archived_at timestamptz                            -- removed, but kept so past patrols still read correctly
);
create index site_checkpoints_site_idx on public.site_checkpoints (site_id);

-- The secret inside each QR code. Kept apart so officers can't read it and "scan" without being there.
create table public.checkpoint_codes (
  checkpoint_id uuid primary key references public.site_checkpoints(id) on delete cascade,
  code          text not null default encode(extensions.gen_random_bytes(12), 'hex')
);

create table public.checkpoint_visits (
  id            uuid primary key,                    -- made on the phone, so a resend isn't counted twice
  shift_id      uuid not null references public.shifts(id) on delete cascade,
  checkpoint_id uuid not null references public.site_checkpoints(id) on delete cascade,
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  at            timestamptz not null,
  scanned       boolean not null,                    -- false = ticked by hand, with a note saying why
  note          text,
  lat           double precision,
  lng           double precision,
  accuracy_m    double precision,
  distance_m    integer,                             -- from the site's postcode; null = phone gave no location
  away          boolean not null default false,      -- outside the site's clock-in radius
  sent_late     boolean not null default false,      -- saved with no signal, time taken from the phone
  check (scanned or note is not null)
);
create index checkpoint_visits_shift_idx on public.checkpoint_visits (shift_id);

alter table public.site_checkpoints  enable row level security;
alter table public.checkpoint_codes  enable row level security;
alter table public.checkpoint_visits enable row level security;

create policy site_checkpoints_mgr on public.site_checkpoints for all
  using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy site_checkpoints_officer on public.site_checkpoints for select using (
  exists (select 1 from public.shifts s where s.site_id = site_checkpoints.site_id and private.offered_to_me(s.id)));
create policy checkpoint_codes_mgr on public.checkpoint_codes for select
  using (private.current_role_is(array['admin','manager']::public.app_role[]));
-- Visits are only ever written by record_checkpoint(), so nobody can edit the evidence.
create policy checkpoint_visits_mgr on public.checkpoint_visits for select
  using (private.current_role_is(array['admin','manager']::public.app_role[]));
create policy checkpoint_visits_officer on public.checkpoint_visits for select using (
  exists (select 1 from public.shift_applications sa
           where sa.shift_id = checkpoint_visits.shift_id and sa.profile_id = private.my_profile_id() and sa.status = 'confirmed'));

create or replace function private.make_checkpoint_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.checkpoint_codes (checkpoint_id) values (new.id);
  return null;
end;
$$;
create trigger site_checkpoints_code after insert on public.site_checkpoints
  for each row execute function private.make_checkpoint_code();
create trigger audit_site_checkpoints after insert or update or delete on public.site_checkpoints
  for each row execute function private.audit();

-- New shifts take the site's setting. Cleaners and other roles without an SIA licence don't patrol.
create or replace function private.default_patrol()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.patrol_every_mins is null then
    select si.patrol_every_mins into new.patrol_every_mins from public.sites si, public.positions p
     where si.id = new.site_id and p.id = new.position_id and p.requires_sia;
  end if;
  return new;
end;
$$;
create trigger shifts_default_patrol before insert on public.shifts
  for each row execute function private.default_patrol();

-- Changing the site's setting updates shifts already posted, unless a manager changed that shift.
-- A shift that has started keeps its rounds, so what was missed can't be rewritten; it only picks up a first setting.
create or replace function private.site_patrol_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.shifts sh set patrol_every_mins = new.patrol_every_mins
    from public.positions p
   where p.id = sh.position_id and p.requires_sia and sh.site_id = new.id and sh.status <> 'cancelled'
     and sh.patrol_every_mins is not distinct from old.patrol_every_mins
     and (sh.starts_at > now() or (old.patrol_every_mins is null and sh.ends_at > now()));
  return null;
end;
$$;
create trigger sites_patrol_changed after update of patrol_every_mins on public.sites
  for each row when (old.patrol_every_mins is distinct from new.patrol_every_mins)
  execute function private.site_patrol_changed();

-- An officer on shift reached a checkpoint. p_code comes from the QR code; without it a note is needed.
create or replace function public.record_checkpoint(p_id uuid, p_shift uuid, p_checkpoint uuid, p_code text, p_note text,
  p_lat double precision, p_lng double precision, p_accuracy double precision, p_taken_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := private.my_profile_id();
  t timestamptz := least(coalesce(p_taken_at, now()), now());
  note text := nullif(btrim(p_note), '');
  s record; a record; d integer;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.checkpoint_visits where id = p_id and profile_id = me) then return; end if;
  if t < now() - interval '6 hours' then
    raise exception 'This was saved on your phone more than 6 hours ago, so it can''t be sent now.';
  end if;
  select sh.site_id, sh.ends_at, sh.patrol_every_mins, si.latitude, si.longitude, si.clock_radius_m into s
    from public.shifts sh join public.sites si on si.id = sh.site_id
    join public.shift_applications sa on sa.shift_id = sh.id and sa.profile_id = me and sa.status = 'confirmed'
   where sh.id = p_shift and sh.status <> 'cancelled';
  if not found then raise exception 'You are not booked on this shift.'; end if;
  if coalesce(s.patrol_every_mins, 0) = 0 then raise exception 'This shift has no patrols.'; end if;
  select clock_in_at, clock_out_at into a from public.attendance where shift_id = p_shift and profile_id = me;
  if a.clock_in_at is null or t < a.clock_in_at then raise exception 'Clock in before you start a patrol.'; end if;
  if t > a.clock_out_at or t > s.ends_at + interval '30 minutes' then raise exception 'This shift has finished.'; end if;
  if not exists (select 1 from public.site_checkpoints where id = p_checkpoint and site_id = s.site_id
                  and (archived_at is null or archived_at > t)) then
    raise exception 'That checkpoint isn''t part of this site''s patrol.';
  end if;
  if p_code is null then
    if note is null then raise exception 'Say why you couldn''t scan the code.'; end if;
  elsif not exists (select 1 from public.checkpoint_codes where checkpoint_id = p_checkpoint and code = p_code) then
    raise exception 'That code isn''t valid.';
  end if;
  if p_lat is not null and p_lng is not null and s.latitude is not null then
    d := private.metres_between(p_lat, p_lng, s.latitude, s.longitude);
  end if;
  insert into public.checkpoint_visits (id, shift_id, checkpoint_id, profile_id, at, scanned, note, lat, lng, accuracy_m, distance_m, away, sent_late)
  values (p_id, p_shift, p_checkpoint, me, t, p_code is not null, left(note, 300), p_lat, p_lng, p_accuracy, d,
          coalesce(d > s.clock_radius_m + least(coalesce(p_accuracy, 0), 100), false), now() - t > interval '2 minutes');
end;
$$;
revoke all on function public.record_checkpoint(uuid, uuid, uuid, text, text, double precision, double precision, double precision, timestamptz) from public, anon;
grant execute on function public.record_checkpoint(uuid, uuid, uuid, text, text, double precision, double precision, double precision, timestamptz) to authenticated;
