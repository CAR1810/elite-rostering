// Runs every 5 minutes (pg_cron). Sends:
// - all managers a panic alarm as soon as an officer presses the panic button or their phone detects a fall (the database runs this at
//   once, then every minute) until a manager answers it or the officer says they're safe
// - officers an "Are you still attending, on time?" check 2 hours before (Yes / No buttons); managers are
//   told if there's no answer an hour later, or the officer says they're running late
// - officers and all managers an alert when someone hasn't clocked in 10 minutes after the start
// - officers a check call notification ("I'm safe" button) when one is due; the officer and all managers
//   an alert when it's 10 minutes overdue, and managers an all-clear if it's then made
// - managers an alert when a shift starting in the next 12 hours still isn't filled
// - officers and managers SIA licence expiry alerts at 90, 30 and 7 days (daytime only)
// - managers a daily reminder while any SIA licence is due its weekly check on the register (daytime only)
// - officers and managers right to work expiry alerts at 90, 30 and 7 days (daytime only)
// - managers an alert when an officer declines a booked shift or can't make it (URGENT if under 24 hours
//   to go), also posted in the officer's Messages conversation. Also run instantly by the database.
// - officers who haven't accepted or declined a booking: chasers every 24h after assignment and the
//   day before (8am to 9pm UK time), and a final one 6 hours before; managers are alerted 3 hours before
// - clients with attendance emails turned on an email when an officer clocks in or says they're running
//   late. Needs the RESEND_API_KEY and EMAIL_FROM function secrets; without them nothing is emailed
// - once a night: deletes clock-in/out photos from shifts that ended over 12 months ago (GDPR)
// Each alert is sent once (private.alerts_sent). Protected by a shared secret header.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3";
import webpush from "npm:web-push@3";
import { isNative, sendNative } from "../_shared/nativePush.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { clientEmail, type ClientEmailRow } from "./clientEmail.ts";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });

const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleString("en-GB", { timeZone: "Europe/London", ...opts });
const time = (d: Date) => fmt(d, { hour: "2-digit", minute: "2-digit" });
const day = (d: Date) => fmt(d, { weekday: "short", day: "numeric", month: "short" });

async function once(key: string) {
  const r = await sql`insert into private.alerts_sent (key) values (${key}) on conflict do nothing returning key`;
  return r.length > 0;
}

const appleTokens = {
  get: async () => (await sql`select value from private.settings where key = 'apns_token'`)[0]?.value as string | undefined,
  set: (v: string) => sql`insert into private.settings (key, value) values ('apns_token', ${v}) on conflict (key) do update set value = excluded.value`,
};

async function push(profileIds: string[], title: string, body: string, url: string, extra: Record<string, unknown> = {}) {
  if (!profileIds.length) return 0;
  const subs = await sql`select id, endpoint, p256dh, auth from public.push_subscriptions where profile_id = any(${profileIds}::uuid[])`;
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      if (isNative(s.endpoint)) await sendNative(s.endpoint, { title, body, url, ...extra }, 1800, (k) => Deno.env.get(k), appleTokens);
      else await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, url, ...extra }), { TTL: 1800, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      console.error(`push: ${e}`);
      if (code === 404 || code === 410) await sql`delete from public.push_subscriptions where id = ${s.id}`;
    }
  }));
  return sent;
}

// Puts a note in the officer's conversation with the office (shows in Messages with an unread badge).
async function officerMessage(profileId: string, body: string) {
  await sql`insert into public.messages (profile_id, sender_id, body) values (${profileId}, ${profileId}, ${body})`;
}

// Emails a client once per key. A failed send is released so the next run tries again.
async function emailClient(key: string, to: string, mail: { subject: string; text: string }) {
  if (!await once(key)) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ from: Deno.env.get("EMAIL_FROM"), to: [to], ...mail }),
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return true;
    console.error(`client email ${key}: ${res.status} ${await res.text()}`);
  } catch (e) {
    console.error(`client email ${key}: ${e}`);
  }
  await sql`delete from private.alerts_sent where key = ${key}`;
  return false;
}

Deno.serve(async (req) => {
  const settings = Object.fromEntries((await sql`select key, value from private.settings`).map((r) => [r.key, r.value]));
  if (!settings.cron_secret || req.headers.get("x-cron-secret") !== settings.cron_secret) {
    return new Response("Forbidden", { status: 403 });
  }
  webpush.setVapidDetails(settings.vapid_subject, settings.vapid_public_key, settings.vapid_private_key);

  const managers = (await sql`select id from public.profiles where active and role in ('admin','manager')`).map((r) => r.id);
  const log: string[] = [];

  // 0. Panic button. First, so nothing else here can hold it up.
  const panics = await sql`
    select pa.id, pa.raised_at, pa.safe_at, pa.acknowledged_at, pa.fall, si.name as site, p.first_name, p.last_name, p.phone
    from public.panic_alerts pa join public.shifts sh on sh.id = pa.shift_id join public.sites si on si.id = sh.site_id
    join public.profiles p on p.id = pa.profile_id
    where pa.closed_at is null and pa.raised_at > now() - interval '6 hours'`;
  for (const r of panics) {
    const who = `${r.first_name} ${r.last_name}`.trim();
    const call = r.phone ? ` Call ${r.phone}.` : "";
    const mins = Math.floor((Date.now() - new Date(r.raised_at).getTime()) / 60000);
    const extra = { tag: `panic-${r.id}`, urgent: true };
    if (r.safe_at) {
      if (await once(`panicsafe:${r.id}`)) {
        await push(managers, "Panic alert: officer says they're safe", `${who} at ${r.site} pressed "I'm safe" at ${time(r.safe_at)}. Speak to them to be sure, then close the alert.${call}`, "/panic", extra);
        log.push(`panicsafe ${r.id}`);
      }
    } else if (!r.acknowledged_at && await once(`panic:${r.id}:${mins}`)) {
      await push(managers, r.fall ? "FALL ALERT" : "PANIC ALERT", `${who} at ${r.site} ${r.fall ? "may have fallen and be hurt. Their phone detected it" : "pressed the panic button"} at ${time(r.raised_at)}.${call} Open to see where they are and answer it.`, "/panic", extra);
      log.push(`panic ${r.id} ${mins}`);
    }
  }

  // 1. "Are you still attending?" check 2 hours before, with Yes / No buttons on the notification
  const soon = await sql`
    select sa.shift_id, sa.profile_id, coalesce(sa.decided_at, sa.applied_at) as assigned_at, sh.starts_at, si.name as site
    from public.shift_applications sa join public.shifts sh on sh.id = sa.shift_id join public.sites si on si.id = sh.site_id
    where sa.status = 'confirmed' and sa.response <> 'declined' and sa.release_requested_at is null
      and sa.attendance_reply is null and sh.status <> 'cancelled'
      and sh.starts_at between now() + interval '15 minutes' and now() + interval '2 hours'`;
  for (const r of soon) {
    if (await once(`check:${r.shift_id}:${r.profile_id}:${new Date(r.assigned_at).getTime()}`)) {
      await sql`update public.shift_applications set attendance_check_sent_at = now()
                where shift_id = ${r.shift_id} and profile_id = ${r.profile_id}`;
      await push([r.profile_id], "Are you still attending?",
        `Your shift at ${r.site} starts at ${time(r.starts_at)}. Will you be there on time? Tap Yes or No.`, "/me#check",
        { shiftId: r.shift_id, actions: [{ action: "yes", title: "Yes, on time" }, { action: "no", title: "No / running late" }] });
      log.push(`check ${r.profile_id}`);
    }
  }

  // 1b. No answer to the check 1 hour later: nudge the officer and tell managers
  const noAnswer = await sql`
    select sa.shift_id, sa.profile_id, sa.attendance_check_sent_at, sh.starts_at, si.name as site, p.first_name, p.last_name, p.phone
    from public.shift_applications sa join public.shifts sh on sh.id = sa.shift_id join public.sites si on si.id = sh.site_id
    join public.profiles p on p.id = sa.profile_id
    left join public.attendance a on a.shift_id = sa.shift_id and a.profile_id = sa.profile_id
    where sa.status = 'confirmed' and sa.response <> 'declined' and sa.release_requested_at is null
      and sa.attendance_reply is null and a.clock_in_at is null and sh.status <> 'cancelled'
      and sa.attendance_check_sent_at < now() - interval '1 hour' and sh.starts_at > now()`;
  for (const r of noAnswer) {
    if (await once(`noanswer:${r.shift_id}:${r.profile_id}:${new Date(r.attendance_check_sent_at).getTime()}`)) {
      const who = `${r.first_name} ${r.last_name}`.trim();
      await push(managers, "No reply: are they attending?",
        `${who} hasn't confirmed they're attending ${r.site} at ${time(r.starts_at)}${r.phone ? `. Call ${r.phone}` : ""}.`, `/shifts/${r.shift_id}`);
      await push([r.profile_id], "Please confirm you're attending",
        `Your shift at ${r.site} starts at ${time(r.starts_at)}. Open the app and tap Yes or No so the office knows.`, "/me#check",
        { shiftId: r.shift_id, actions: [{ action: "yes", title: "Yes, on time" }, { action: "no", title: "No / running late" }] });
      log.push(`noanswer ${r.profile_id}`);
    }
  }

  // 1c. Officer says they're running late
  const running = await sql`
    select sa.shift_id, sa.profile_id, sa.attendance_replied_at, sa.attendance_late_mins, sa.attendance_note,
      sh.starts_at, si.name as site, p.first_name, p.last_name, p.phone
    from public.shift_applications sa join public.shifts sh on sh.id = sa.shift_id join public.sites si on si.id = sh.site_id
    join public.profiles p on p.id = sa.profile_id
    where sa.attendance_reply = 'late' and sa.attendance_replied_at > now() - interval '1 day'
      and sa.status = 'confirmed' and sh.status <> 'cancelled' and sh.ends_at > now()`;
  for (const r of running) {
    if (await once(`runlate:${r.shift_id}:${r.profile_id}:${new Date(r.attendance_replied_at).getTime()}`)) {
      const who = `${r.first_name} ${r.last_name}`.trim();
      const note = r.attendance_note ? `: ${r.attendance_note}` : "";
      await push(managers, "Running late", `${who} will be about ${r.attendance_late_mins} min late for ${r.site} (starts ${time(r.starts_at)})${note}${r.phone ? `. ${r.phone}` : ""}`, `/shifts/${r.shift_id}`);
      await officerMessage(r.profile_id, `⏱️ Running late: I'll be about ${r.attendance_late_mins} minutes late for my shift at ${r.site}, ${day(r.starts_at)} ${time(r.starts_at)}${note}`);
      log.push(`runlate ${r.profile_id}`);
    }
  }

  // 2. Not clocked in 10 minutes after the start
  const late = await sql`
    select sa.shift_id, sa.profile_id, sa.attendance_reply, sa.attendance_late_mins, sh.starts_at, si.name as site, p.first_name, p.last_name, p.phone
    from public.shift_applications sa join public.shifts sh on sh.id = sa.shift_id join public.sites si on si.id = sh.site_id
    join public.profiles p on p.id = sa.profile_id
    left join public.attendance a on a.shift_id = sa.shift_id and a.profile_id = sa.profile_id
    where sa.status = 'confirmed' and sa.response <> 'declined' and sh.status <> 'cancelled' and a.clock_in_at is null
      and sh.starts_at between now() - interval '6 hours' and now() - interval '10 minutes'
      and sh.ends_at > now()`;
  for (const r of late) {
    if (await once(`late:${r.shift_id}:${r.profile_id}`)) {
      const who = `${r.first_name} ${r.last_name}`.trim();
      await push(managers, "Not clocked in", `${who} hasn't clocked in at ${r.site} (started ${time(r.starts_at)})${r.attendance_reply === "late" ? `, said they'd be ${r.attendance_late_mins} min late` : ""}${r.phone ? `. Call ${r.phone}` : ""}.`, "/dashboard#attendance");
      await push([r.profile_id], "You haven't clocked in", `Your shift at ${r.site} started at ${time(r.starts_at)}. Clock in now, or call the office.`, "/me");
      log.push(`late ${r.profile_id}`);
    }
  }

  // 2b. Check calls. Only recent ones, so a clock-in sent late from a phone doesn't set off a string of old alerts.
  const calls = await sql`
    select c.shift_id, c.profile_id, c.due_at, c.made_at, c.due_at < now() - interval '10 minutes' as overdue, si.name as site, p.first_name, p.last_name, p.phone
    from public.check_call_schedule c join public.shifts sh on sh.id = c.shift_id join public.sites si on si.id = sh.site_id
    join public.profiles p on p.id = c.profile_id
    where c.ends_at > now() - interval '1 hour'
      and ((c.made_at is null and c.due_at between now() - interval '30 minutes' and now()) or c.made_at > now() - interval '30 minutes')`;
  for (const r of calls) {
    const key = `${r.shift_id}:${r.profile_id}:${new Date(r.due_at).getTime()}`;
    const who = `${r.first_name} ${r.last_name}`.trim();
    const action = { shiftId: r.shift_id, actions: [{ action: "safe", title: "I'm safe" }] };
    if (r.made_at) {
      const [alerted] = await sql`select 1 from private.alerts_sent where key = ${`callmissed:${key}`}`;
      if (alerted && await once(`callok:${key}`)) {
        await push(managers, "Officer is safe", `${who} at ${r.site} made their ${time(r.due_at)} check call at ${time(r.made_at)}.`, `/shifts/${r.shift_id}`);
        log.push(`callok ${r.profile_id}`);
      }
    } else if (r.overdue) {
      if (await once(`callmissed:${key}`)) {
        await push(managers, "URGENT: missed check call", `${who} at ${r.site} hasn't made their ${time(r.due_at)} check call.${r.phone ? ` Call ${r.phone}.` : ""}`, `/shifts/${r.shift_id}`, { urgent: true });
        await push([r.profile_id], "Check call overdue", `Your ${time(r.due_at)} check call is overdue and the office has been alerted. Tap I'm safe, or phone them.`, "/me#check-call", action);
        log.push(`callmissed ${r.profile_id}`);
      }
    } else if (await once(`calldue:${key}`)) {
      await push([r.profile_id], "Check call: are you safe?", `Your ${time(r.due_at)} check call at ${r.site} is due. Tap I'm safe.`, "/me#check-call", action);
      log.push(`calldue ${r.profile_id}`);
    }
  }

  // 3. Unfilled shifts starting in the next 12 hours
  const unfilled = await sql`
    select sh.id, sh.starts_at, sh.officers_needed, si.name as site,
      (select count(*) from public.shift_applications sa where sa.shift_id = sh.id and sa.status = 'confirmed' and sa.response <> 'declined')::int as filled
    from public.shifts sh join public.sites si on si.id = sh.site_id
    where sh.status = 'open' and sh.starts_at between now() and now() + interval '12 hours'`;
  for (const r of unfilled) {
    if (await once(`unfilled:${r.id}`)) {
      await push(managers, "Shift not covered", `${site(r)} at ${time(r.starts_at)} has ${r.filled} of ${r.officers_needed} officers.`, `/shifts/${r.id}`);
      log.push(`unfilled ${r.id}`);
    }
  }
  function site(r: { site: string; starts_at: Date }) { return `${r.site}, ${day(r.starts_at)}`; }

  // 4. SIA licence expiry (8am to 8pm UK time only)
  const hour = Number(fmt(new Date(), { hour: "2-digit", hour12: false }));
  if (hour >= 8 && hour < 20) {
    const lic = await sql`
      select l.id, l.profile_id, l.expires_on, (l.expires_on - current_date) as days, p.first_name, p.last_name
      from public.sia_licences l join public.profiles p on p.id = l.profile_id
      where p.active and l.expires_on - current_date <= 90
        and not exists (select 1 from public.sia_licences n where n.profile_id = l.profile_id and n.expires_on > l.expires_on)`;
    for (const r of lic) {
      const days = Number(r.days);
      const threshold = days < 0 ? "expired" : days <= 7 ? "7" : days <= 30 ? "30" : "90";
      if (await once(`sia:${r.id}:${threshold}`)) {
        const when = days < 0 ? "has expired" : `expires in ${days} days (${day(new Date(r.expires_on))})`;
        await push([r.profile_id], "SIA licence renewal", `Your SIA licence ${when}. Please renew it and upload your new badge in My profile.`, "/me/profile");
        await push(managers, "SIA licence expiring", `${r.first_name} ${r.last_name}'s SIA licence ${when}.`, `/staff/${r.profile_id}`);
        log.push(`sia ${r.id} ${threshold}`);
      }
    }

    // 4a. Weekly recheck of licences on the SIA register. Same rule as siaCheckDue in src/lib/sia.ts
    const [{ due }] = await sql`
      select count(*)::int as due from public.sia_licences l join public.profiles p on p.id = l.profile_id
      where p.active and l.problem is null and l.expires_on >= current_date
        and (l.verified_on is null or l.verified_on <= current_date - 7)`;
    if (due && await once(`siacheck:${fmt(new Date(), { year: "numeric", month: "2-digit", day: "2-digit" })}`)) {
      await push(managers, "SIA licences to check", `${due} SIA ${due === 1 ? "licence is" : "licences are"} due a check on the SIA register.`, "/staff/sia-checks");
      log.push(`siacheck ${due}`);
    }

    // 4b. Right to work expiry, from the manager's Home Office check
    const rtw = await sql`
      select v.profile_id, v.rtw_expires_on, v.rtw_expires_on::text as expires, (v.rtw_expires_on - current_date) as days, p.first_name, p.last_name
      from public.vetting_files v join public.profiles p on p.id = v.profile_id
      where p.active and v.rtw_expires_on - current_date <= 90`;
    for (const r of rtw) {
      const days = Number(r.days);
      const threshold = days < 0 ? "expired" : days <= 7 ? "7" : days <= 30 ? "30" : "90";
      if (await once(`rtw:${r.profile_id}:${r.expires}:${threshold}`)) {
        const when = days < 0 ? "has expired" : days === 0 ? "expires today" : `expires in ${days} days (${day(new Date(r.rtw_expires_on))})`;
        await push([r.profile_id], "Right to work check due", `Your right to work ${when}. Please add a new Home Office share code in My profile.`, "/me/profile");
        await push(managers, "Right to work expiring", `${r.first_name} ${r.last_name}'s right to work ${when}. It needs checking again.`, `/staff/${r.profile_id}#right-to-work`);
        log.push(`rtw ${r.profile_id} ${threshold}`);
      }
    }
  }

  // 5. Officer declined a booked shift, or can't make it (sickness etc). Within 24 hours of the start = urgent.
  const RELEASE: Record<string, string> = { sickness: "sickness", holiday: "holiday", no_longer_available: "no longer available" };
  const replies = await sql`
    select sa.shift_id, sa.profile_id, sa.response, sa.responded_at, sa.release_reason, sa.release_note, sa.release_requested_at,
      sa.attendance_check_sent_at, sh.starts_at, si.name as site, p.first_name, p.last_name, p.phone
    from public.shift_applications sa join public.shifts sh on sh.id = sa.shift_id join public.sites si on si.id = sh.site_id
    join public.profiles p on p.id = sa.profile_id
    where sa.status = 'confirmed' and sh.status <> 'cancelled' and sh.ends_at > now()
      and ((sa.response = 'declined' and sa.responded_at > now() - interval '1 day')
        or sa.release_requested_at > now() - interval '1 day')`;
  for (const r of replies) {
    const who = `${r.first_name} ${r.last_name}`.trim();
    const where = `${r.site}, ${day(r.starts_at)} ${time(r.starts_at)}`;
    const hoursToGo = (new Date(r.starts_at).getTime() - Date.now()) / 36e5;
    const urgent = hoursToGo < 24;
    const call = r.phone ? ` Call ${r.phone}.` : "";
    const soonText = hoursToGo <= 0 ? "The shift has started." : hoursToGo < 1 ? `Starts in ${Math.max(1, Math.round(hoursToGo * 60))} min.` : urgent ? `Starts in ${Math.round(hoursToGo)} hours.` : "";
    if (r.response === "declined" && await once(`declined:${r.shift_id}:${r.profile_id}:${new Date(r.responded_at).getTime()}`)) {
      await push(managers, urgent ? "URGENT: last-minute decline" : "Shift declined", `${who} declined ${where}. ${soonText} The shift needs covering.${urgent ? call : ""}`.replace(/\s+/g, " "), `/shifts/${r.shift_id}`);
      log.push(`declined ${r.profile_id}`);
    }
    if (r.release_requested_at && r.response !== "declined" && await once(`release:${r.shift_id}:${r.profile_id}:${new Date(r.release_requested_at).getTime()}`)) {
      const reason = RELEASE[r.release_reason] ?? r.release_reason;
      const title = urgent ? (r.release_reason === "sickness" ? "URGENT: off sick" : "URGENT: can't make shift") : "Release requested";
      await push(managers, title, `${who} can't make ${where} (${reason})${r.release_note ? `: ${r.release_note}` : ""}. ${soonText}${urgent ? call : ""}`.replace(/\s+/g, " ").trim(), `/shifts/${r.shift_id}`);
      await officerMessage(r.profile_id, `${r.release_reason === "sickness" ? "🤒" : "⚠️"} I can't make my shift at ${where} (${reason})${r.release_note ? `: ${r.release_note}` : ""}`);
      log.push(`release ${r.profile_id}`);
    }
  }

  // 6. Chase officers who haven't accepted or declined a shift they were booked on
  const quiet = hour < 8 || hour >= 21;
  const unanswered = await sql`
    select sa.shift_id, sa.profile_id, sa.last_chased_at, coalesce(sa.decided_at, sa.applied_at) as assigned_at,
      sh.starts_at, sh.ends_at, si.name as site, po.name as role, p.first_name, p.last_name, p.phone
    from public.shift_applications sa join public.shifts sh on sh.id = sa.shift_id join public.sites si on si.id = sh.site_id
    join public.positions po on po.id = sh.position_id join public.profiles p on p.id = sa.profile_id
    where sa.status = 'confirmed' and sa.response = 'pending' and sa.release_requested_at is null
      and sh.status <> 'cancelled' and sh.starts_at > now()`;
  const now = Date.now(), H = 36e5;
  for (const r of unanswered) {
    const assigned = new Date(r.assigned_at).getTime();
    const sinceAssigned = (now - assigned) / H;
    const untilStart = (new Date(r.starts_at).getTime() - now) / H;
    const sinceChased = r.last_chased_at ? (now - new Date(r.last_chased_at).getTime()) / H : Infinity;
    const key = `${r.shift_id}:${r.profile_id}:${assigned}`;
    const what = `${r.role} at ${r.site}, ${day(r.starts_at)} ${time(r.starts_at)}–${time(r.ends_at)}`;

    let chase: string | null = null;
    if (untilStart <= 6 && sinceAssigned >= 0.5) chase = "final";
    else if (!quiet && untilStart <= 24 && sinceAssigned >= 1 && sinceChased >= 3) chase = "daybefore";
    else if (!quiet && sinceAssigned >= 24 && sinceChased >= 12) chase = `day${Math.floor(sinceAssigned / 24)}`;
    if (chase && await once(`chase:${key}:${chase}`)) {
      await push([r.profile_id], chase === "final" ? "Your shift starts soon: please confirm" : "Please confirm your shift",
        `You haven't accepted or declined ${what}. Open the app and tap Accept or Decline.`, "/me");
      await sql`update public.shift_applications set last_chased_at = now(), chase_count = chase_count + 1
                where shift_id = ${r.shift_id} and profile_id = ${r.profile_id}`;
      log.push(`chase ${chase} ${r.profile_id}`);
    }

    if (untilStart <= 3 && sinceAssigned >= 0.5 && await once(`unconfirmed:${key}`)) {
      const who = `${r.first_name} ${r.last_name}`.trim();
      await push(managers, "Booking not confirmed", `${who} still hasn't accepted ${what}${r.phone ? `. Call ${r.phone}` : ""}.`, `/shifts/${r.shift_id}`);
      log.push(`unconfirmed ${r.profile_id}`);
    }
  }

  // 7. Nightly: delete clock photos older than 12 months
  const today = fmt(new Date(), { year: "numeric", month: "2-digit", day: "2-digit" });
  if (hour === 3 && await once(`purge:${today}`)) {
    const old = await sql`
      select a.shift_id, a.profile_id, a.clock_in_photo_path, a.clock_out_photo_path
      from public.attendance a join public.shifts s on s.id = a.shift_id
      where s.ends_at < now() - interval '12 months'
        and (a.clock_in_photo_path is not null or a.clock_out_photo_path is not null)
      limit 1000`;
    const paths = old.flatMap((r) => [r.clock_in_photo_path, r.clock_out_photo_path]).filter(Boolean) as string[];
    if (paths.length) {
      const storage = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).storage.from("staff-documents");
      for (let i = 0; i < paths.length; i += 100) await storage.remove(paths.slice(i, i + 100));
      for (const r of old) {
        await sql`update public.attendance set clock_in_photo_path = null, clock_out_photo_path = null
                  where shift_id = ${r.shift_id} and profile_id = ${r.profile_id}`;
      }
      log.push(`purged ${paths.length} photos`);
    }
  }

  // 8. Clients who asked for it: officer clocked in on site, or running late and not there yet.
  // Only recent events, so turning this on doesn't email about earlier shifts.
  if (Deno.env.get("RESEND_API_KEY") && Deno.env.get("EMAIL_FROM")) {
    const clockedIn = await sql`
      select a.shift_id, a.profile_id, a.clock_in_at, sh.starts_at, si.name as site, p.first_name, p.last_name, c.contact_name, c.contact_email
      from public.attendance a join public.shifts sh on sh.id = a.shift_id join public.sites si on si.id = sh.site_id
      join public.clients c on c.id = si.client_id join public.profiles p on p.id = a.profile_id
      where c.attendance_emails and c.active and c.contact_email is not null and a.clock_in_photo_path is not null
        and a.clock_in_at > now() - case when a.clock_in_sent_late then interval '7 hours' else interval '1 hour' end`;
    for (const r of clockedIn) {
      if (await emailClient(`client-in:${r.shift_id}:${r.profile_id}`, r.contact_email, clientEmail("clockin", r as unknown as ClientEmailRow))) log.push(`client-in ${r.profile_id}`);
    }
    const runningLate = await sql`
      select sa.shift_id, sa.profile_id, sa.attendance_replied_at, sa.attendance_late_mins, sh.starts_at, si.name as site, p.first_name, p.last_name, c.contact_name, c.contact_email
      from public.shift_applications sa join public.shifts sh on sh.id = sa.shift_id join public.sites si on si.id = sh.site_id
      join public.clients c on c.id = si.client_id join public.profiles p on p.id = sa.profile_id
      left join public.attendance a on a.shift_id = sa.shift_id and a.profile_id = sa.profile_id
      where c.attendance_emails and c.active and c.contact_email is not null
        and sa.attendance_reply = 'late' and sa.attendance_replied_at > now() - interval '1 hour' and a.clock_in_at is null
        and sa.status = 'confirmed' and sa.response <> 'declined' and sa.release_requested_at is null
        and sh.status <> 'cancelled' and sh.ends_at > now()`;
    for (const r of runningLate) {
      if (await emailClient(`client-late:${r.shift_id}:${r.profile_id}:${new Date(r.attendance_replied_at).getTime()}`, r.contact_email, clientEmail("late", r as unknown as ClientEmailRow))) log.push(`client-late ${r.profile_id}`);
    }
  }

  return Response.json({ ok: true, sent: log });
});
