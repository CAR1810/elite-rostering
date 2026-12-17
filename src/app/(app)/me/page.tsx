import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { VAPID_PUBLIC_KEY } from "@/lib/push";
import { addDays, fmtDay, fmtTime, hoursBetween, londonDate } from "@/lib/time";
import { loadTimesheet } from "@/lib/timesheets";
import PushSetup from "@/components/PushSetup";
import ClockButton from "@/components/ClockButton";
import { applyForShift, clearUnavailable, requestRelease, respondToShift, setUnavailable, withdraw } from "./actions";

const RELEASE_LABEL: Record<string, string> = { sickness: "Sickness", holiday: "Holiday", no_longer_available: "No longer available" };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

function ShiftCard({ s, children }: { s: Row; children?: React.ReactNode }) {
  const q = encodeURIComponent(`${s.sites?.address ?? ""} ${s.sites?.postcode ?? ""}`);
  return (
    <div className="border rounded-lg p-3 text-sm space-y-1">
      <div className="font-semibold">{fmtDay(s.starts_at)} · {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} ({hoursBetween(s.starts_at, s.ends_at).toFixed(1)} hrs)</div>
      <div>{s.positions?.name} at {s.sites?.name}</div>
      <div className="text-slate-600">
        {s.sites?.address}, {s.sites?.postcode} · <a className="underline" target="_blank" href={`https://www.google.com/maps/dir/?api=1&destination=${q}`}>Directions</a>
      </div>
      {s.hourly_rate && <div>£{Number(s.hourly_rate).toFixed(2)} per hour</div>}
      {s.uniform && <div><b>Uniform:</b> {s.uniform}</div>}
      {s.notes && <div className="text-slate-600">{s.notes}</div>}
      {s.sites?.instructions && <div className="text-slate-600">Site instructions: {s.sites.instructions}</div>}
      {children}
    </div>
  );
}

export default async function MyPage() {
  const me = await getMe();
  const supabase = await createClient();
  const now = new Date().toISOString();
  const recent = new Date(Date.now() - 4 * 3600000).toISOString();

  const [{ data: offers }, { data: apps }, { data: sia }, { data: unavailable }, { data: attendance }] = await Promise.all([
    supabase.from("shift_offers").select("shifts!inner(*, sites(name, address, postcode, instructions), positions(name))").eq("profile_id", me.id).gte("shifts.ends_at", now),
    supabase.from("shift_applications").select("status, response, release_reason, release_requested_at, shifts!inner(*, sites(name, address, postcode, instructions), positions(name))").eq("profile_id", me.id).gte("shifts.ends_at", recent),
    supabase.from("sia_licences").select("licence_number, licence_type, expires_on").eq("profile_id", me.id).order("expires_on", { ascending: false }),
    supabase.from("availability").select("day, note").eq("profile_id", me.id).eq("available", false).gte("day", londonDate(new Date())).order("day"),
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

  return (
    <div className="space-y-5 max-w-lg">
      <h1 className="text-2xl font-semibold">Hello, {me.first_name}</h1>
      <PushSetup profileId={me.id} vapidKey={VAPID_PUBLIC_KEY} />
      <a href="/me/profile" className="card block text-sm hover:bg-slate-50">
        <b>My profile</b>: add your photo, SIA badge, addresses, work history, documents and bank details. →
      </a>

      <section className="card space-y-3">
        <h2 className="font-semibold">Available shifts</h2>
        {available.length === 0 && <p className="text-sm text-slate-500">No shifts available right now. We&apos;ll notify you when one comes up.</p>}
        {available.map((s: Row) => (
          <ShiftCard key={s.id} s={s}>
            {statusOf.get(s.id) === "applied" ? (
              <div className="flex items-center gap-3">
                <span className="text-green-700 font-medium">Applied, waiting for confirmation</span>
                <form action={withdraw.bind(null, s.id)}><button className="text-sm underline">Withdraw</button></form>
              </div>
            ) : (
              <form action={applyForShift.bind(null, s.id)}><button className="btn w-full mt-1">Apply for this shift</button></form>
            )}
          </ShiftCard>
        ))}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">My upcoming shifts</h2>
        {mine.length === 0 && <p className="text-sm text-slate-500">No confirmed shifts yet.</p>}
        {mine.map((s: Row) => {
          const a = att.get(s.id);
          const app = s.app;
          if (app.response === "pending") {
            return (
              <ShiftCard key={s.id} s={s}>
                <div className="font-medium text-blue-700">The office has booked you on this shift. Please accept or decline.</div>
                <div className="flex gap-2 mt-1">
                  <form action={respondToShift.bind(null, s.id, true)} className="grow"><button className="btn w-full">Accept</button></form>
                  <form action={respondToShift.bind(null, s.id, false)} className="grow"><button className="btn-secondary w-full">Decline</button></form>
                </div>
              </ShiftCard>
            );
          }
          return (
            <ShiftCard key={s.id} s={s}>
              {app.release_requested_at ? (
                <div className="text-amber-700 font-medium">You&apos;ve asked to be released ({RELEASE_LABEL[app.release_reason]}). Waiting for the office to reply.</div>
              ) : !a?.clock_in_at && (
                <details className="text-sm">
                  <summary className="cursor-pointer underline text-slate-600">Can&apos;t make this shift?</summary>
                  <form action={requestRelease.bind(null, s.id)} className="space-y-2 mt-2">
                    <select name="reason" required className="input" defaultValue="">
                      <option value="" disabled>Choose a reason</option>
                      <option value="sickness">Sickness</option>
                      <option value="holiday">Holiday</option>
                      <option value="no_longer_available">No longer available</option>
                    </select>
                    <input name="note" placeholder="Anything the office should know (optional)" className="input" />
                    <button className="btn-secondary w-full">Ask to be released</button>
                  </form>
                </details>
              )}
              {a?.clock_in_at && <div className="text-green-700">Clocked in {new Date(a.clock_in_at).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}{a.clock_out_at && `, out ${new Date(a.clock_out_at).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}`}</div>}
              {canClock(s) && !a?.clock_in_at && nowMs <= Date.parse(s.ends_at) && <ClockButton shiftId={s.id} profileId={me.id} siteName={s.sites?.name ?? ""} action="in" />}
              {canClock(s) && a?.clock_in_at && !a?.clock_out_at && <ClockButton shiftId={s.id} profileId={me.id} siteName={s.sites?.name ?? ""} action="out" />}
              {!canClock(s) && !a?.clock_in_at && <div className="text-xs text-slate-500">You can clock in from 30 minutes before the start.</div>}
            </ShiftCard>
          );
        })}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">My earnings</h2>
        {earnings.map((e) => (
          <div key={e.label} className="border rounded-lg p-3 text-sm space-y-1">
            <div className="flex justify-between"><b>{e.label}</b><span className="text-green-700 font-semibold">£{e.approvedPay.toFixed(2)}</span></div>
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
    </div>
  );
}
