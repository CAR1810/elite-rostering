import Link from "next/link";
import { Suspense } from "react";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc } from "@/lib/time";
import { RemindButton, chasedText } from "@/components/RemindButton";
import { replyOf } from "@/lib/replies";
import { SIA_PROBLEM, siaCheckDue } from "@/lib/sia";
import { shareCodeToCheck } from "@/lib/vetting";
import Avatar from "@/components/Avatar";
import PushSetup from "@/components/PushSetup";
import { VAPID_PUBLIC_KEY } from "@/lib/push";
import { currentCheckCall, isMissed, type CheckCall } from "@/lib/checkCalls";
import Insights from "./Insights";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

const uk = (d: string) => new Date(d).toLocaleDateString("en-GB");
const daysUntil = (d: string) => Math.round((Date.parse(d) - Date.parse(londonDate(new Date()))) / 864e5);
const SHARE_CODE = "Home Office share code to check";
const name = (p: Row) => `${p.first_name} ${p.last_name}`.trim();

function Tile({ label, value, tone, href }: { label: string; value: number; tone: "red" | "amber" | "green" | "slate"; href: string }) {
  const tones = { red: "bg-red-600", amber: "bg-amber-500", green: "bg-green-600", slate: "bg-slate-300" };
  return (
    <a href={href} className="card flex flex-col p-4 transition-colors hover:border-slate-400 last:col-span-2 md:last:col-span-1">
      <div className="flex items-center justify-between text-3xl font-medium tabular-nums leading-none">{value}<span aria-hidden className={`w-2 h-2 rounded-full ${tones[tone]}`} /></div>
      <div className="mt-2 text-sm leading-snug text-slate-600">{label}</div>
    </a>
  );
}

/** The latest check call for someone on site. */
function CheckCallStatus({ call, now, phone }: { call?: CheckCall; now: number; phone: string | null }) {
  if (!call) return null;
  if (call.made_at) return <span className="block text-green-700">✓ Check call made at {fmtTime(call.made_at)}</span>;
  if (!isMissed(call, now)) return <span className="block text-slate-600">Check call due at {fmtTime(call.due_at)}</span>;
  return <span className="block font-medium text-red-700">Missed {fmtTime(call.due_at)} check call{phone ? <> · <a className="underline" href={`tel:${phone}`}>{phone}</a></> : ""}</span>;
}

function Panel({ id, title, empty, children, count }: { id: string; title: string; empty: string; count: number; children: React.ReactNode }) {
  return (
    <section id={id} className="card mb-4 break-inside-avoid space-y-2 scroll-mt-20">
      <h2 className="font-semibold">{title} <span className="ml-1 text-slate-500 font-normal tabular-nums">{count}</span></h2>
      {count === 0 ? <p className="text-sm text-slate-500">{empty}</p> : <ul className="text-sm divide-y">{children}</ul>}
    </section>
  );
}

export default async function Dashboard() {
  const me = await requireManager();
  const supabase = await createClient();
  const today = londonDate(new Date());
  const in90 = addDays(today, 90);
  const in60 = addDays(today, 60);
  const dayStart = londonToUtc(today, "00:00").toISOString();
  const dayEnd = londonToUtc(addDays(today, 1), "00:00").toISOString();
  const weekEnd = londonToUtc(addDays(today, 8), "00:00").toISOString();
  const yearAgo = addDays(today, -365);

  const liveFrom = new Date(Date.now() - 16 * 3600000).toISOString();
  const liveTo = new Date(Date.now() + 2 * 3600000).toISOString();
  const [{ data: todays }, { data: upcoming }, { data: pending }, { data: staff }, { data: certs }, { data: submitted }, { data: unchecked }, { data: live }, { data: replies }] = await Promise.all([
    supabase.from("shifts").select("id, starts_at, ends_at, officers_needed, status, sites(name), positions(name), shift_applications(status, response, release_reason, release_requested_at, attendance_check_sent_at, attendance_reply, attendance_late_mins, profiles!shift_applications_profile_id_fkey(first_name, last_name, phone))")
      .gte("starts_at", dayStart).lt("starts_at", dayEnd).neq("status", "cancelled").order("starts_at"),
    supabase.from("shifts").select("id, starts_at, ends_at, officers_needed, sites(name), positions(name), shift_applications(status, response)")
      .eq("status", "open").gte("starts_at", new Date().toISOString()).lt("starts_at", weekEnd).order("starts_at"),
    supabase.from("shift_applications").select("shift_id, profiles!shift_applications_profile_id_fkey(first_name, last_name), shifts!inner(starts_at, status, sites(name))")
      .eq("status", "applied").gte("shifts.starts_at", new Date().toISOString()),
    supabase.from("profiles").select("id, first_name, last_name, active, profile_positions(positions(requires_sia)), sia_licences!sia_licences_profile_id_fkey(expires_on, verified_on, problem), vetting_files!vetting_files_profile_id_fkey(status, conditional_until, rtw_expires_on, rtw_share_code, rtw_checked_code, approved_on, last_rescreened_on), push_subscriptions(id)")
      .eq("active", true),
    supabase.from("staff_certificates").select("name, expires_on, profiles!inner(id, first_name, last_name, active)")
      .lte("expires_on", in60).eq("profiles.active", true).order("expires_on"),
    supabase.from("vetting_files").select("submitted_on, profiles!vetting_files_profile_id_fkey!inner(id, first_name, last_name)")
      .not("submitted_on", "is", null).in("status", ["not_started", "in_progress"]).order("submitted_on"),
    supabase.from("sia_licences").select("profile_id, profiles!sia_licences_profile_id_fkey!inner(id, first_name, last_name)").is("verified_on", null).is("problem", null),
    supabase.from("shift_applications")
      .select("profile_id, shift_id, attendance_check_sent_at, attendance_reply, attendance_late_mins, profiles!shift_applications_profile_id_fkey(first_name, last_name, phone), shifts!inner(id, starts_at, ends_at, status, sites(name))")
      .eq("status", "confirmed").neq("response", "declined").neq("shifts.status", "cancelled").gte("shifts.ends_at", liveFrom).lte("shifts.starts_at", liveTo),
    supabase.from("shift_applications")
      .select("shift_id, profile_id, status, response, responded_at, release_reason, release_note, release_requested_at, last_chased_at, chase_count, profiles!shift_applications_profile_id_fkey(first_name, last_name), shifts!inner(starts_at, ends_at, status, sites(name))")
      .eq("status", "confirmed").neq("shifts.status", "cancelled").gte("shifts.ends_at", new Date().toISOString())
      .or("response.eq.declined,response.eq.pending,release_requested_at.not.is.null"),
  ]);
  const { count: newIncidents } = await supabase.from("incidents").select("id", { count: "exact", head: true }).is("reviewed_at", null);
  const { count: holidayRequests } = await supabase.from("holiday_requests").select("id", { count: "exact", head: true }).eq("status", "requested");
  const toAct = (replies ?? []).filter((a: Row) => a.response === "declined" || a.release_requested_at)
    .sort((a: Row, b: Row) => a.shifts.starts_at.localeCompare(b.shifts.starts_at));
  const awaiting = (replies ?? []).filter((a: Row) => a.response === "pending" && !a.release_requested_at)
    .sort((a: Row, b: Row) => a.shifts.starts_at.localeCompare(b.shifts.starts_at));
  const liveIds = [...new Set((live ?? []).map((l: Row) => l.shift_id))];
  const { data: att } = liveIds.length ? await supabase.from("attendance").select("shift_id, profile_id, clock_in_at, clock_out_at").in("shift_id", liveIds) : { data: [] };
  const { data: checkCalls } = liveIds.length
    ? await supabase.from("check_call_schedule").select("shift_id, profile_id, due_at, made_at").in("shift_id", liveIds).gt("ends_at", new Date().toISOString()).order("due_at")
    : { data: [] };
  const attOf = (l: Row) => (att ?? []).find((a) => a.shift_id === l.shift_id && a.profile_id === l.profile_id);
  const nowMs = Date.now();
  const notIn = (live ?? []).filter((l: Row) => !attOf(l)?.clock_in_at && Date.parse(l.shifts.starts_at) <= nowMs && Date.parse(l.shifts.ends_at) > nowMs)
    .sort((a: Row, b: Row) => a.shifts.starts_at.localeCompare(b.shifts.starts_at));
  const onSite = (live ?? []).filter((l: Row) => attOf(l)?.clock_in_at && !attOf(l)?.clock_out_at);
  const checkCallOf = (l: Row) => currentCheckCall((checkCalls ?? []).filter((c) => c.shift_id === l.shift_id && c.profile_id === l.profile_id), nowMs).current;
  const startingSoon = (live ?? []).filter((l: Row) => !attOf(l)?.clock_in_at && Date.parse(l.shifts.starts_at) > nowMs);
  const notOut = (live ?? []).filter((l: Row) => attOf(l)?.clock_in_at && !attOf(l)?.clock_out_at && Date.parse(l.shifts.ends_at) < nowMs - 30 * 60000);
  const toCheck = new Map<string, { p: Row; what: string[] }>();
  for (const v of (submitted ?? []) as Row[]) toCheck.set(v.profiles.id, { p: v.profiles, what: [`screening details submitted ${uk(v.submitted_on)}`] });
  for (const l of (unchecked ?? []) as Row[]) {
    const e = toCheck.get(l.profiles.id) ?? { p: l.profiles, what: [] };
    e.what.push("SIA badge to check");
    toCheck.set(l.profiles.id, e);
  }

  const sia: { p: Row; issue: string; tone: string; sort: string }[] = [];
  const vetting: { p: Row; issue: string; tone?: string; sort: string }[] = [];
  let noPush = 0;
  let siaDue = 0;
  for (const p of (staff ?? []) as Row[]) {
    const needsSia = (p.profile_positions ?? []).some((pp: Row) => pp.positions?.requires_sia);
    const latest = (p.sia_licences ?? []).map((l: Row) => l.expires_on).sort().at(-1) as string | undefined;
    const verified = (p.sia_licences ?? []).some((l: Row) => l.verified_on && l.expires_on >= today);
    const bad = (p.sia_licences ?? []).find((l: Row) => l.problem && l.expires_on >= today);
    siaDue += (p.sia_licences ?? []).filter((l: Row) => siaCheckDue(l, today)).length;
    if (bad) sia.push({ p, issue: `${SIA_PROBLEM[bad.problem]} when last checked`, tone: "red", sort: "0" });
    else if (needsSia && !latest) sia.push({ p, issue: "No SIA licence on file", tone: "red", sort: "0" });
    else if (latest && latest < today) sia.push({ p, issue: `Expired ${uk(latest)}`, tone: "red", sort: latest });
    else if (latest && latest <= in90) sia.push({ p, issue: `Expires ${uk(latest)} (${daysUntil(latest)} days)`, tone: "amber", sort: latest });
    else if (needsSia && !verified) sia.push({ p, issue: "Licence not checked on the SIA register", tone: "amber", sort: "1" });

    const v = Array.isArray(p.vetting_files) ? p.vetting_files[0] : p.vetting_files;
    if (v) {
      if (v.status === "not_started" || v.status === "in_progress") vetting.push({ p, issue: `BS 7858 screening ${v.status.replace("_", " ")}`, sort: "2" });
      if (v.status === "failed") vetting.push({ p, issue: "BS 7858 screening failed", sort: "0" });
      if (v.status === "conditional") vetting.push({ p, issue: `Conditional employment${v.conditional_until ? ` ends ${uk(v.conditional_until)}` : ""}`, sort: v.conditional_until ?? "1" });
      if (v.rtw_expires_on && v.rtw_expires_on <= in90) {
        const expired = v.rtw_expires_on < today;
        vetting.push({ p, issue: `Right to work ${expired ? "expired" : "expires"} ${uk(v.rtw_expires_on)}${expired ? "" : ` (${daysUntil(v.rtw_expires_on)} days)`}`, tone: expired ? "red" : undefined, sort: v.rtw_expires_on });
      }
      if (shareCodeToCheck(v)) {
        const e = toCheck.get(p.id) ?? { p, what: [] };
        e.what.push(SHARE_CODE);
        toCheck.set(p.id, e);
      }
      const last = v.last_rescreened_on ?? v.approved_on;
      if (v.status === "complete" && last && last < yearAgo) vetting.push({ p, issue: `Annual re-screen due (last ${uk(last)})`, sort: last });
    }
    if (!(p.push_subscriptions ?? []).length) noPush++;
  }
  sia.sort((a, b) => a.sort.localeCompare(b.sort));
  vetting.sort((a, b) => a.sort.localeCompare(b.sort));

  const confirmedCount = (s: Row) => s.shift_applications.filter((a: Row) => a.status === "confirmed" && a.response !== "declined").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p className="text-sm text-slate-600">{fmtDay(new Date())} · signed in as {me.first_name}</p>
      </div>

      <PushSetup profileId={me.id} vapidKey={VAPID_PUBLIC_KEY} />

      {!!newIncidents && (
        <Link href="/incidents" className="card flex items-center justify-between gap-3 border-red-200 bg-red-50 p-4 text-sm font-medium text-red-900">
          {newIncidents} incident {newIncidents === 1 ? "report" : "reports"} to review <span aria-hidden>›</span>
        </Link>
      )}

      {!!holidayRequests && (
        <Link href="/holidays" className="card flex items-center justify-between gap-3 border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          {holidayRequests} holiday {holidayRequests === 1 ? "request" : "requests"} to answer <span aria-hidden>›</span>
        </Link>
      )}

      {siaDue > 0 && (
        <Link href="/staff/sia-checks" className="card flex items-center justify-between gap-3 border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-900">
          {siaDue} SIA {siaDue === 1 ? "licence is" : "licences are"} due a check on the SIA register <span aria-hidden>›</span>
        </Link>
      )}

      <section id="attendance" className="card space-y-3">
        <h2 className="font-semibold">Live attendance</h2>
        <dl className="grid grid-cols-3 gap-4 pb-1 sm:flex sm:gap-12">
          {([[onSite.length, "On site", ""], [notIn.length, "Not clocked in", notIn.length ? "text-red-600" : ""], [startingSoon.length, "Starting in 2 hours", ""]] as const).map(([n, label, cls]) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dt className="mt-1.5 text-sm leading-snug text-slate-600">{label}</dt>
              <dd className={`text-4xl font-medium leading-none tabular-nums ${cls}`}>{n}</dd>
            </div>
          ))}
        </dl>
        {notIn.length > 0 && (
          <ul className="text-sm divide-y border border-red-200 rounded-lg bg-red-50">
            {notIn.map((l: Row) => {
              const mins = Math.round((nowMs - Date.parse(l.shifts.starts_at)) / 60000);
              return (
                <li key={l.shift_id + l.profile_id} className="px-3 py-2.5 flex flex-wrap justify-between gap-x-4 gap-y-1">
                  <span><Link href={`/shifts/${l.shift_id}`} className="underline font-medium">{name(l.profiles)}</Link> · {l.shifts.sites?.name} · started {fmtTime(l.shifts.starts_at)}</span>
                  <span className="text-red-700">{mins} min late{l.profiles.phone ? <> · <a className="underline" href={`tel:${l.profiles.phone}`}>{l.profiles.phone}</a></> : ""}</span>
                </li>
              );
            })}
          </ul>
        )}
        {onSite.length > 0 && (
          <ul className="text-sm divide-y">
            {onSite.map((l: Row) => (
              <li key={l.shift_id + l.profile_id} className="py-2 flex items-center gap-3">
                <Avatar p={l.profiles} />
                <span className="grow"><span className="font-medium">{name(l.profiles)}</span><span className="block text-slate-600">{l.shifts.sites?.name}</span><CheckCallStatus call={checkCallOf(l)} now={nowMs} phone={l.profiles.phone} /></span>
                <span className="text-right text-slate-600 tabular-nums">In at {fmtTime(attOf(l)!.clock_in_at!)}<span className="block text-slate-500">Until {fmtTime(l.shifts.ends_at)}</span></span>
              </li>
            ))}
          </ul>
        )}
        {startingSoon.length > 0 && (
          <ul className="text-sm divide-y">
            {startingSoon.sort((a: Row, b: Row) => a.shifts.starts_at.localeCompare(b.shifts.starts_at)).map((l: Row) => {
              const c = l.attendance_reply === "yes" ? { t: "✓ Confirmed on time", cls: "text-green-700" }
                : l.attendance_reply === "late" ? { t: `Running late, about ${l.attendance_late_mins} min`, cls: "text-amber-700 font-medium" }
                : l.attendance_check_sent_at ? { t: "No reply to attendance check yet", cls: "text-amber-700" }
                : { t: "Attendance check not sent yet", cls: "text-slate-500" };
              return (
                <li key={l.shift_id + l.profile_id} className="py-2 flex items-center gap-3">
                  <Avatar p={l.profiles} />
                  <span className="grow flex flex-wrap items-center justify-between gap-x-4">
                  <span><Link href={`/shifts/${l.shift_id}`} className="underline font-medium">{name(l.profiles)}</Link><span className="block text-slate-600">{l.shifts.sites?.name}, starts {fmtTime(l.shifts.starts_at)}</span></span>
                  <span className={c.cls}>{c.t}{l.attendance_reply !== "yes" && l.profiles.phone ? <> · <a className="underline" href={`tel:${l.profiles.phone}`}>{l.profiles.phone}</a></> : ""}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {notOut.length > 0 && <p className="text-sm text-amber-700">Haven&apos;t clocked out: {notOut.map((l: Row) => `${name(l.profiles)} (${l.shifts.sites?.name}, ended ${fmtTime(l.shifts.ends_at)})`).join(", ")}</p>}
        <p className="text-xs text-slate-500">Staff are asked 2 hours before their shift to confirm they&apos;re attending on time. Managers get a push notification if someone says no or running late, doesn&apos;t answer within an hour, or is 10 minutes late clocking in, if notifications are on for this device.</p>
      </section>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <Tile label="Staff submissions to check" value={toCheck.size} tone={toCheck.size ? "amber" : "green"} href="#tocheck" />
        <Tile label="Shifts today" value={(todays ?? []).length} tone="slate" href="#today" />
        <Tile label="Not covered, next 7 days" value={(upcoming ?? []).length} tone={(upcoming ?? []).length ? "red" : "green"} href="#uncovered" />
        <Tile label="Declines and release requests" value={toAct.length} tone={toAct.length ? "red" : "green"} href="#replies" />
        <Tile label="Applications to review" value={(pending ?? []).length} tone={(pending ?? []).length ? "amber" : "green"} href="#pending" />
        <Tile label="SIA licence issues" value={sia.length} tone={sia.some((s) => s.tone === "red") ? "red" : sia.length ? "amber" : "green"} href="#sia" />
        <Tile label="Certificate expiries" value={(certs ?? []).length} tone={(certs ?? []).length ? "amber" : "green"} href="#certs" />
      </div>

      <Suspense fallback={<div className="card text-sm text-slate-500">Loading figures…</div>}>
        <Insights />
      </Suspense>

      <div className="lg:columns-2 gap-4 -mb-4">
        <Panel id="tocheck" title="Submitted by staff, waiting for you to check" count={toCheck.size} empty="Nothing waiting to be checked.">
          {[...toCheck.values()].map((c) => (
            <li key={c.p.id} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <Link href={`/staff/${c.p.id}${c.what.includes(SHARE_CODE) ? "#right-to-work" : ""}`} className="underline">{name(c.p)}</Link>
              <span className="text-amber-700">{c.what.join(" · ")}</span>
            </li>
          ))}
        </Panel>

        <Panel id="today" title="Today's shifts" count={(todays ?? []).length} empty="No shifts today.">
          {(todays ?? []).map((s: Row) => {
            const booked = s.shift_applications.filter((a: Row) => a.status === "confirmed");
            const conf = booked.filter((a: Row) => a.response !== "declined");
            const short = conf.length < s.officers_needed;
            return (
              <li key={s.id} className="py-2">
                <Link href={`/shifts/${s.id}`} className="font-medium underline">{fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} · {s.sites?.name}</Link>
                <span className={short ? "text-red-600 ml-2" : "text-green-700 ml-2"}>{conf.length}/{s.officers_needed}</span>
                <div className="text-slate-600">{s.positions?.name}</div>
                {booked.map((a: Row, i: number) => {
                  const rep = replyOf(a);
                  return (
                    <div key={i} className="text-slate-700">
                      {name(a.profiles)}{a.profiles.phone ? ` (${a.profiles.phone})` : ""}{rep && <span className={`ml-2 ${rep.cls}`}>{rep.text}</span>}
                    </div>
                  );
                })}
              </li>
            );
          })}
        </Panel>

        <Panel id="uncovered" title="Shifts not covered (next 7 days)" count={(upcoming ?? []).length} empty="Every shift in the next 7 days is covered.">
          {(upcoming ?? []).map((s: Row) => (
            <li key={s.id} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <Link href={`/shifts/${s.id}`} className="underline">{fmtDay(s.starts_at)} {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} · {s.sites?.name}</Link>
              <span className="text-red-600 whitespace-nowrap">{confirmedCount(s)}/{s.officers_needed}{s.shift_applications.some((a: Row) => a.status === "applied") ? " · applicants" : ""}</span>
            </li>
          ))}
        </Panel>

        <Panel id="replies" title="Staff replies to booked shifts" count={toAct.length + awaiting.length} empty="No declines, release requests or unanswered bookings.">
          {[...toAct, ...awaiting].map((a: Row) => {
            const rep = replyOf(a)!;
            return (
              <li key={a.shift_id + a.profile_id} className="py-2">
                <div className="flex justify-between gap-2">
                  <Link href={`/shifts/${a.shift_id}`} className="underline">{name(a.profiles)} · {a.shifts.sites?.name}, {fmtDay(a.shifts.starts_at)} {fmtTime(a.shifts.starts_at)}</Link>
                  <span className={`${rep.cls} text-right`}>{rep.text}</span>
                </div>
                {a.response === "pending" && !a.release_requested_at && Date.parse(a.shifts.starts_at) > nowMs && (
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <span>{chasedText(a.chase_count, a.last_chased_at) ?? "Not reminded yet"}</span>
                    <RemindButton shiftId={a.shift_id} profileId={a.profile_id} small />
                  </div>
                )}
                {a.release_note && <div className="text-slate-600">&quot;{a.release_note}&quot;</div>}
              </li>
            );
          })}
        </Panel>

        <Panel id="pending" title="Applications waiting for a decision" count={(pending ?? []).length} empty="Nothing to review.">
          {(pending ?? []).map((a: Row, i: number) => (
            <li key={i} className="py-2">
              <Link href={`/shifts/${a.shift_id}`} className="underline">{name(a.profiles)}</Link> applied for {a.shifts.sites?.name}, {fmtDay(a.shifts.starts_at)} {fmtTime(a.shifts.starts_at)}
            </li>
          ))}
        </Panel>

        <Panel id="sia" title="SIA licence issues" count={sia.length} empty="All SIA licences are valid for at least 90 days.">
          {sia.map((s) => (
            <li key={s.p.id} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <Link href={`/staff/${s.p.id}`} className="underline">{name(s.p)}</Link>
              <span className={s.tone === "red" ? "text-red-600" : "text-amber-700"}>{s.issue}</span>
            </li>
          ))}
        </Panel>

        <Panel id="certs" title="Certificates expired or expiring within 60 days" count={(certs ?? []).length} empty="No certificates expiring soon.">
          {(certs ?? []).map((c: Row, i: number) => (
            <li key={i} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <Link href={`/staff/${c.profiles.id}`} className="underline">{name(c.profiles)}</Link>
              <span className={c.expires_on < today ? "text-red-600" : "text-amber-700"}>{c.name}: {c.expires_on < today ? "expired" : "expires"} {uk(c.expires_on)}</span>
            </li>
          ))}
        </Panel>

        <Panel id="vetting" title="BS 7858 and right to work" count={vetting.length} empty="All vetting files are complete and up to date.">
          {vetting.map((v, i) => (
            <li key={i} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <Link href={`/staff/${v.p.id}`} className="underline">{name(v.p)}</Link>
              <span className={v.tone === "red" ? "text-red-600" : "text-amber-700"}>{v.issue}</span>
            </li>
          ))}
        </Panel>
      </div>

      <p className="text-sm text-slate-600">
        {(staff ?? []).length} active staff · {noPush} without shift notifications turned on.
      </p>
    </div>
  );
}
