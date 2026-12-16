# Elite Rostering

Staff rostering platform for Elite Support Services, replacing Ubeya.
Plan: https://claude.ai/artifact/1pG2L5rWcN8XqzXTKBBwXA

## Stack
- Next.js (App Router) installable web app (PWA)
- Supabase project `elite-rostering` (London, eu-west-2): Postgres with row-level security, email sign-in, storage
- Hosting: Vercel

## Stage 1 (this version)
- Email link sign-in; admin, manager and officer access levels
- Staff records with roles worked, pay rate and admin-only bank details
- SIA licences with expiry warnings
- BS 7858 vetting file: identity, 5-year address and employment/education history,
  automatic detection of gaps over 31 days, reference tracking, right to work, Basic DBS,
  financial and sanctions checks, signed forms, interview, sign-off and annual re-screen
- Clients and sites, with postcode lookup for the clock-in location and radius

## Stage 2
- Rota board by week (filled, unfilled, applied), copy last week, post shifts (repeat over several days, overnight shifts)
- Offer a shift to eligible staff only: right role, BS 7858 complete or conditional, valid verified SIA licence
  of the right type, not marked unavailable, not already booked
- Web push notifications (Supabase Edge Function `send-push`; VAPID keys are in `private.settings`)
- Officers apply from their phone; managers confirm or decline with double-booking and 11-hour rest warnings
- Officers: available shifts, my shifts with directions, days I can't work, iPhone Add to Home Screen guide
- Announcements to all staff by push

## Run locally
```
cp .env.example .env.local
npm install
npm run dev
```

## Database
Migrations live in `supabase/migrations/` and have been applied to the Supabase project.

### First admin
Only a named email can become the first admin. Set it once in the Supabase SQL editor:
```sql
insert into private.settings (key, value) values ('bootstrap_admin_email', 'you@yourcompany.co.uk');
```
Then sign in with that email. Everyone else must be added as a staff member first, and signs in
with the email on their record.

## Deploy to Vercel
1. Import this repository at https://vercel.com/new
2. Add the two environment variables from `.env.example`
3. In Supabase, Authentication > URL Configuration, set the Site URL to the Vercel address and
   add `https://<your-vercel-address>/auth/callback` to the redirect URLs
