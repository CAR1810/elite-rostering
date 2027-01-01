import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { VAPID_PUBLIC_KEY } from "@/lib/push";
import Link from "next/link";
import { addDays, fmtDay, fmtTime, hoursBetween, londonDate } from "@/lib/time";
import { seenAt } from "@/lib/seen";
import { loadTimesheet } from "@/lib/timesheets";
import PushSetup from "@/components/PushSetup";
import { Icon } from "@/components/AppNav";
import CheckCallButton from "@/components/CheckCallButton";
import ClockButton from "@/components/ClockButton";
import PanicButton from "@/components/PanicButton";
import MarkSeen from "@/components/MarkSeen";
import PatrolCard from "@/components/PatrolCard";
import { CHECKPOINT_COLS, VISIT_COLS } from "@/lib/patrol";
import ShiftCard, { Row, SHIFT_SELECT, mapsUrl } from "./ShiftCard";
import { clearUnavailable, confirmAttendance, requestRelease, respondToShift, setUnavailable } from "./actions";

const RELEASE_LABEL: Record<string, string> = { sickness: "Sickness", holiday: "Holiday", no_longer_available: "No longer available" };

const ukTime = (d: string) => new Date(d).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });

function ReleaseForm({ shiftId }: { shiftId: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer underline opacity-80">Can&apos;t make this shift?</summary>
      <form action={requestRelease.bind(null, shiftId)} className="space-y-2 mt-2 text-slate-900">
        <select name="reason" required className="input" defaultValue="">
          <option value="" disabled>Choose a reason</option>
          <option value="sickness">Sickness</option>
          <option value="holiday">Holiday</option>
          <option value="no_longer_available">No longer available</option>
        </select>
        <input name="note" placeholder="Anything the office should know (optional)" className="input" />
        <button className="btn-secondary w-full">Ask to be released</button>
      </form>
      <p className="opacity-80">Going on holiday? <Link href="/me/holidays" className="underline">Ask for the time off</Link> instead, and it covers every shift on those days.</p>
    </details>
  );
}

/** The 2-hour "Are you still attending, on time?" question on the next-shift card. */
function AttendanceCheck({ shiftId, startsAt }: { shiftId: string; startsAt: string }) {
  return (
    <div id="check" className="rounded-xl bg-white/10 p-4 space-y-3 scroll-mt-4">
      <p className="font-semibold">Are you still attending, and will you be on time for {fmtTime(startsAt)}?</p>
      <form action={confirmAttendance.bind(null, shiftId)}>
        <input type="hidden" name="reply" value="yes" />
        <button className="btn-secondary w-full py-3 border-white">Yes, I&apos;ll be there on time</button>
      </form>
      <details className="text-sm">
        <summary className="cursor-pointer underline">Yes, but I&apos;m running late</summary>
        <form action={confirmAttendance.bind(null, shiftId)} className="space-y-2 mt-2 text-slate-900">
          <input type="hidden" name="reply" value="late" />
          <select name="late_mins" required className="input" defaultValue="">
            <option value="" disabled>About how late?</option>
            {[10, 15, 20, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? "s" : ""}`}</option>)}
          </select>
          <input name="note" placeholder="Why? (optional, e.g. train delayed)" className="input" />
          <button className="btn-secondary w-full">Tell the office</button>
        </form>
      </details>
      <details className="text-sm" open={false}>
        <summary className="cursor-pointer underline">No, I can&apos;t attend</summary>
        <form action={requestRelease.bind(null, shiftId)} className="space-y-2 mt-2 text-slate-900">
          <select name="reason" required className="input" defaultValue="">
            <option value="" disabled>Choose a reason</option>
            <option value="sickness">Sickness</option>
            <option value="no_longer_available">Emergency / no longer available</option>
            <option value="holiday">Holiday</option>
          </select>
          <input name="note" placeholder="Anything the office should know (optional)" className="input" />
          <button className="btn-secondary w-full">Tell the office I can&apos;t attend</button>
        </form>
      </details>
    </div>
  );
}

export default async function MyPage() {
  const me = await getMe();
  const supabase = await createClient();
  const now = new Date().toISOString();
  const recent = new Date(Date.now() - 4 * 3600000).toISOString();

  const [{ data: offers }, { data: apps }, { data: sia }, { data: unavailable }, { data: attendance }] = await Promise.all([
    supabase.from("shift_offers").select(`seen_at, shifts!inner(${SHIFT_SELECT})`).eq("profile_id", me.id).gte("shifts.ends_at", now),
    supabase.from("shift_applications").select(`status, response, decided_at, release_reason, release_requested_at, attendance_check_sent_at, attendance_reply, attendance_late_mins, shifts!inner(${SHIFT_SELECT})`).eq("profile_id", me.id).gte("shifts.ends_at", recent),
    supabase.from("sia_licences").select("licence_number, licence_type, expires_on").eq("profile_id", me.id).order("expires_on", { ascending: false }),
    supabase.from("availability").select("day, note").eq("profile_id", me.id).eq("available", false).is("holiday_id", null).gte("day", londonDate(new Date())).order("day"),
    supabase.from("attendance").select("shift_id, clock_in_at, clock_out_at").eq("profile_id", me.id),
  ]);
  const att = new Map((attendance ?? []).map((a) => [a.shift_id, a]));
  const nowMs = Date.now();
  const canClock = (s: Row) => nowMs >= Date.parse(s.starts_at) - 30 * 60000 && nowMs <= Date.parse(s.ends_at) + 4 * 3600000;

  const statusOf = new Map((apps ?? []).map((a: Row) => [a.shifts.id, a.status]));
  const available = (offers ?? []).map((o: Row) => o.shifts)
    .filter((s: Row) => s.status === "open" && !["confirmed", "declined"].includes(statusOf.get(s.id) ?? ""))
    .sort((a: Row, b: Row) => a.starts_at.localeCompare(b.starts_at));
  const mine = (apps ?? []).filter((a: Row) => a.status === "confirmed" && a.response !== "declined" && a.shifts.status !== "cancelled")
    .map((a: Row) => ({ ...a.shifts, app: a }))
    .sort((a: Row, b: Row) => a.starts_at.localeCompare(b.starts_at));
  // Bookings they haven't looked at since being booked
  const offerOf = new Map((offers ?? []).map((o: Row) => [o.shifts.id, o]));
  const unseen = (s: Row) => !seenAt(offerOf.get(s.id), s.app);
  // Earnings: this month and last month, from manager-approved timesheets
  const todayStr = londonDate(new Date());
  const monthStart = `${todayStr.slice(0, 7)}-01`;
  const nextMonth = addDays(`${todayStr.slice(0, 7)}-28`, 4).slice(0, 7) + "-01";
  const lastMonthStart = `${addDays(monthStart, -1).slice(0, 7)}-01`;
  const sheet = (await loadTimesheet(supabase, lastMonthStart, addDays(nextMonth, -1))).filter((r) => r.profileId === me.id);
  const pay = (r: { hours: number | null; rate: number | null }) => (r.hours ?? 0) * (r.rate ?? 0);
  const inMonth = (r: { rosteredStart: string }, start: string) => londonDate(r.rosteredStart) >= start && londonDate(r.rosteredStart) < (start === monthStart ? nextMonth : monthStart);
  const earnings = [["This month", monthStart], ["Last month", lastMonthStart]].map(([label, start]) => {
    const rows = sheet.filter((r) => inMonth(r, start));
    const approved = rows.filter((r) => r.approved);
    const waiting = rows.filter((r) => !r.approved && r.hours !== null);
    const upcoming = rows.filter((r) => Date.parse(r.rosteredStart) > nowMs);
    return {
      label, approved,
      approvedPay: approved.reduce((t, r) => t + pay(r), 0),
      approvedHours: approved.reduce((t, r) => t + (r.hours ?? 0), 0),
      waitingPay: waiting.reduce((t, r) => t + pay(r), 0), waitingCount: waiting.length,
      upcomingPay: upcoming.reduce((t, r) => t + hoursBetween(r.rosteredStart, r.rosteredEnd) * (r.rate ?? 0), 0), upcomingCount: upcoming.length,
    };
  });
  const latest = sia?.[0];
  const days = latest ? Math.round((Date.parse(latest.expires_on) - Date.now()) / 864e5) : null;

  const toReply = mine.filter((s: Row) => s.app.response === "pending");
  const accepted = mine.filter((s: Row) => {
    const a = att.get(s.id);
    if (s.app.response === "pending" || a?.clock_out_at) return false;
    return !!a?.clock_in_at || nowMs <= Date.parse(s.ends_at); // hide shifts that ended without a clock-in
  });
  const next = accepted[0];
  const later = accepted.slice(1);
  const nextAtt = next ? att.get(next.id) : undefined;
  const onShift = !!nextAtt?.clock_in_at;
  const [{ data: checkpoints }, { data: visits }] = onShift && next.patrol_every_mins
    ? await Promise.all([
        supabase.from("site_checkpoints").select(CHECKPOINT_COLS).eq("site_id", next.site_id),
        supabase.from("checkpoint_visits").select(VISIT_COLS).eq("shift_id", next.id),
      ])
    : [{ data: null }, { data: null }];
  const { data: checkCalls } = onShift
    ? await supabase.from("check_call_schedule").select("due_at, made_at").eq("shift_id", next.id).eq("profile_id", me.id).gt("ends_at", now).order("due_at")
    : { data: null };
  const { data: panic } = await supabase.from("panic_alerts")
    .select("id, raised_at, lat, acknowledged_at, fall")
    .eq("profile_id", me.id).is("safe_at", null).is("closed_at", null).maybeSingle();
  // Any booked shift from 1 hour before to 4 hours after, clocked in or out. Same times as raise_panic().
  const panicShift = mine.find((s: Row) => nowMs >= Date.parse(s.starts_at) - 3600000 && nowMs <= Date.parse(s.ends_at) + 4 * 3600000);
  const askCheck = !!next && !onShift && !next.app.release_requested_at && !next.app.attendance_reply
    && (!!next.app.attendance_check_sent_at || nowMs >= Date.parse(next.starts_at) - 2 * 3600000);
  const applied = available.filter((s: Row) => statusOf.get(s.id) === "applied").length;
  const greeting = (() => { const h = Number(new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit" })); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; })();

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-slate-500">{fmtDay(new Date())}</p>
        <h1 className="text-2xl font-semibold">{greeting}, {me.first_name}</h1>
      </div>
      {(panicShift || panic) && <PanicButton shiftId={panicShift?.id} alert={panic} />}
      <PushSetup profileId={me.id} vapidKey={VAPID_PUBLIC_KEY} />

      {toReply.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold">Needs your reply <span className="pill bg-blue-100 text-blue-800">{toReply.length}</span></h2>
          {toReply.map((s: Row) => (
            <ShiftCard key={s.id} s={s}>
              {unseen(s) && <MarkSeen shiftId={s.id} />}
              <div className="rounded-lg bg-blue-50 px-3 py-2 text-blue-900 font-medium">The office has booked you on this shift. Please accept or decline.</div>
              <div className="flex gap-2">
                <form action={respondToShift.bind(null, s.id, true)} className="grow"><button className="btn w-full py-3">Accept</button></form>
                <form action={respondToShift.bind(null, s.id, false)} className="grow"><button className="btn-secondary w-full py-3">Decline</button></form>
              </div>
            </ShiftCard>
          ))}
        </section>
      )}

      {next ? (
        <section className="on-dark overflow-hidden rounded-2xl bg-slate-900 text-white">
          <div className="tape" />
          <div className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className={`text-sm font-medium ${onShift ? "text-hivis" : "text-white"}`}>{onShift ? "On shift now" : "Your next shift"}</span>
            <span className="text-sm text-slate-300">{fmtDay(next.starts_at)}</span>
          </div>
          <div>
            <div className="text-5xl font-medium tracking-tight tabular-nums">{fmtTime(next.starts_at)}<span className="text-slate-400"> – {fmtTime(next.ends_at)}</span></div>
            <div className="mt-1 text-lg font-medium">{next.sites?.name}</div>
            <div className="text-sm text-slate-300">{next.positions?.name}{next.job_type ? ` · ${next.job_type}` : ""} · {hoursBetween(next.starts_at, next.ends_at).toFixed(1)} hours{next.hourly_rate ? ` · £${Number(next.hourly_rate).toFixed(2)}/hr` : ""}</div>
          </div>
          {unseen(next) && <MarkSeen key={next.id} shiftId={next.id} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
            <a href={mapsUrl(next)} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-white/10 hover:bg-white/15 px-3 py-2">
              <div className="text-xs text-slate-400">Address, tap for directions</div>
              <div>{next.sites?.address}, {next.sites?.postcode}</div>
            </a>
            {next.uniform && (
              <div className="rounded-xl bg-white/10 px-3 py-2">
                <div className="text-xs text-slate-400">Uniform</div>
                <div>{next.uniform}</div>
              </div>
            )}
          </div>
          {(next.notes || next.sites?.instructions) && (
            <div className="text-sm text-slate-300 space-y-1">
              {next.notes && <p>{next.notes}</p>}
              {next.sites?.instructions && <p><b className="text-white">Site instructions:</b> {next.sites.instructions}</p>}
            </div>
          )}
          {!!checkCalls?.length && <CheckCallButton shiftId={next.id} calls={checkCalls} renderedAt={nowMs} />}
          {askCheck && <AttendanceCheck shiftId={next.id} startsAt={next.starts_at} />}
          {!onShift && next.app.attendance_reply === "yes" && <p className="text-sm text-green-300">✓ You&apos;ve told the office you&apos;ll be there on time.</p>}
          {!onShift && next.app.attendance_reply === "late" && <p className="text-sm text-amber-300">You&apos;ve told the office you&apos;ll be about {next.app.attendance_late_mins} minutes late.</p>}
          {checkpoints && visits && <PatrolCard key={next.id} shiftId={next.id} shift={next} checkpoints={checkpoints} visits={visits} renderedAt={nowMs} />}
          <div className="[&_.btn-accent]:py-4 [&_.btn-accent]:text-lg [&_.btn-accent]:rounded-xl">
            {next.app.release_requested_at ? (
              <div className="rounded-xl bg-amber-400/20 text-amber-200 px-3 py-2 text-sm font-medium">You&apos;ve asked to be released ({RELEASE_LABEL[next.app.release_reason]}). Waiting for the office to reply.</div>
            ) : canClock(next) && !nextAtt?.clock_in_at && nowMs <= Date.parse(next.ends_at) ? (
              <ClockButton shiftId={next.id} profileId={me.id} siteName={next.sites?.name ?? ""} action="in" />
            ) : canClock(next) && onShift ? (
              <div className="space-y-2">
                <p className="text-sm text-green-300">✓ Clocked in at {ukTime(nextAtt!.clock_in_at!)}</p>
                <ClockButton shiftId={next.id} profileId={me.id} siteName={next.sites?.name ?? ""} action="out" />
              </div>
            ) : (
              <div className="rounded-xl bg-white/10 px-3 py-3 text-center text-sm text-slate-300">
                Clock in opens at {fmtTime(new Date(Date.parse(next.starts_at) - 30 * 60000))}{londonDate(next.starts_at) !== todayStr ? ` on ${fmtDay(next.starts_at)}` : ""}
              </div>
            )}
          </div>
          {!next.app.release_requested_at && !nextAtt?.clock_in_at && !askCheck && <ReleaseForm shiftId={next.id} />}
          </div>
        </section>
      ) : (
        <section className="card text-center py-8 space-y-1">
          <Icon name="calendar" className="w-7 h-7 mx-auto mb-2 text-slate-400" />
          <p className="font-medium">No shifts booked</p>
          <p className="text-sm text-slate-500">Have a look at the work on offer below.</p>
        </section>
      )}

      <Link href="/me/incidents" className="card flex items-center gap-3 text-sm hover:bg-slate-50">
        <span className="grow"><b>Report an incident</b><span className="block text-slate-500">Tell the office about something that happened on site</span></span>
        <span className="text-slate-400 text-xl">›</span>
      </Link>

      <Link href="/me/shifts" className="flex items-center gap-4 card p-4 hover:bg-slate-50">
        <span className={`grid place-items-center w-12 h-12 rounded-xl text-xl font-medium tabular-nums ${available.length ? "bg-hivis text-slate-900" : "bg-slate-100 text-slate-500"}`}>{available.length}</span>
        <span className="grow">
          <span className="block font-semibold">{available.length === 1 ? "Shift available" : "Shifts available"}</span>
          <span className="block text-sm text-slate-500">{available.length ? `Next: ${fmtDay(available[0].starts_at)} at ${available[0].sites?.name}${applied ? ` · applied for ${applied}` : ""}` : "We'll notify you when one comes up"}</span>
        </span>
        <span className="text-slate-400 text-xl">›</span>
      </Link>

      {later.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Coming up</h2>
          {later.map((s: Row) => (
            <ShiftCard key={s.id} s={s}>
              {unseen(s) && <MarkSeen shiftId={s.id} />}
              {s.app.release_requested_at
                ? <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 font-medium">You&apos;ve asked to be released ({RELEASE_LABEL[s.app.release_reason]}). Waiting for the office to reply.</div>
                : <ReleaseForm shiftId={s.id} />}
            </ShiftCard>
          ))}
        </section>
      )}
      <section className="card space-y-3">
        <h2 className="font-semibold">My earnings</h2>
        {earnings.map((e) => (
          <div key={e.label} className="border-t pt-3 text-sm space-y-1">
            <div className="flex justify-between"><b>{e.label}</b><span className="text-lg font-medium tabular-nums">£{e.approvedPay.toFixed(2)}</span></div>
            <div className="text-slate-600">Approved: {e.approved.length} shifts, {e.approvedHours.toFixed(2)} hours</div>
            {e.waitingCount > 0 && <div className="text-amber-700">Waiting for approval: {e.waitingCount} shifts, about £{e.waitingPay.toFixed(2)}</div>}
            {e.upcomingCount > 0 && <div className="text-slate-600">Still to work: {e.upcomingCount} shifts, about £{e.upcomingPay.toFixed(2)}</div>}
            {e.approved.length > 0 && (
              <details>
                <summary className="cursor-pointer underline text-slate-600">Approved shifts</summary>
                <ul className="mt-1 space-y-0.5">
                  {e.approved.map((r) => (
                    <li key={r.shiftId} className="flex justify-between gap-2">
                      <span>{fmtDay(r.rosteredStart)} · {r.site} · {r.hours?.toFixed(2)} hrs</span>
                      <span>£{pay(r).toFixed(2)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
        <p className="text-xs text-slate-500">Amounts are before tax and other deductions. Only shifts approved by the office count towards your pay.</p>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Days I can&apos;t work</h2>
        <p className="text-sm text-slate-600">For odd days. For a holiday, <Link href="/me/holidays" className="underline">ask for time off</Link>.</p>
        <ul className="text-sm space-y-1">
          {(unavailable ?? []).map((u) => (
            <li key={u.day} className="flex items-center gap-2">
              {fmtDay(u.day)} {u.note && <span className="text-slate-500">· {u.note}</span>}
              <form action={clearUnavailable.bind(null, u.day)}><button className="text-xs underline">remove</button></form>
            </li>
          ))}
        </ul>
        <form action={setUnavailable} className="flex flex-wrap gap-2 items-end">
          <div><label className="label">Date</label><input name="day" type="date" required className="input" /></div>
          <div className="grow"><label className="label">Reason (optional)</label><input name="note" className="input" /></div>
          <button className="btn">Add</button>
        </form>
      </section>

      <Link href="/me/holidays" className="card flex items-center gap-3 text-sm hover:bg-slate-50">
        <span className="grow"><b>Holidays and time off</b><span className="block text-slate-500">Ask for time off and see your requests and balance</span></span>
        <span className="text-slate-400 text-xl">›</span>
      </Link>

      <section className="card space-y-1">
        <h2 className="font-semibold">My SIA licence</h2>
        {latest ? (
          <>
            <p className="text-sm">{latest.licence_type} · {latest.licence_number.replace(/(\d{4})(?=\d)/g, "$1 ")}</p>
            <p className={`text-sm ${days !== null && days <= 90 ? "text-amber-700 font-medium" : ""}`}>
              Expires {new Date(latest.expires_on).toLocaleDateString("en-GB")}
              {days !== null && days <= 90 && ` (${days} days). Please renew and send the new badge to the office.`}
            </p>
          </>
        ) : (
          <p className="text-sm text-slate-600">No licence on file. Please send your SIA badge to the office.</p>
        )}
      </section>
      <Link href="/me/profile" className="card flex items-center gap-3 text-sm hover:bg-slate-50">
        <span className="grow"><b>My profile</b><span className="block text-slate-500">Photo, SIA badge, addresses, work history, documents and bank details</span></span>
        <span className="text-slate-400 text-xl">›</span>
      </Link>
      <Link href="/help" className="card flex items-center gap-3 text-sm hover:bg-slate-50">
        <span className="grow"><b>Help</b><span className="block text-slate-500">Installing the app, notifications, clocking in, earnings</span></span>
        <span className="text-slate-400 text-xl">›</span>
      </Link>
    </div>
  );
}
