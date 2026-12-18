import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, fmtDay, fmtTime, londonDate, weekStart } from "@/lib/time";
import { defaultPeriod, loadTimesheet } from "@/lib/timesheets";
import { adjust, approve, unapprove } from "./actions";

const money = (n: number) => `£${n.toFixed(2)}`;

export default async function TimesheetsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; show?: string }> }) {
  await requireManager();
  const sp = await searchParams;
  const def = defaultPeriod();
  const from = sp.from || def.from, to = sp.to || def.to;
  const show = sp.show ?? "all";
  const supabase = await createClient();
  const all = await loadTimesheet(supabase, from, to);
  const now = Date.now();
  const past = all.filter((r) => Date.parse(r.rosteredStart) <= now);
  const needsFix = past.filter((r) => r.hours === null && Date.parse(r.rosteredEnd) < now);
  const toApprove = past.filter((r) => r.hours !== null && !r.approved);
  const rows = show === "approve" ? toApprove : show === "fix" ? needsFix : show === "approved" ? all.filter((r) => r.approved) : all;

  const approvedHours = all.filter((r) => r.approved).reduce((t, r) => t + (r.hours ?? 0), 0);
  const approvedPay = all.filter((r) => r.approved).reduce((t, r) => t + (r.hours ?? 0) * (r.rate ?? 0), 0);

  const today = londonDate(new Date());
  const thisWeek = weekStart(today);
  const lastMonthEnd = addDays(`${today.slice(0, 7)}-01`, -1);
  const presets = [
    ["This week", thisWeek, today],
    ["Last week", addDays(thisWeek, -7), addDays(thisWeek, -1)],
    ["This month", `${today.slice(0, 7)}-01`, today],
    ["Last month", `${lastMonthEnd.slice(0, 7)}-01`, lastMonthEnd],
  ];
  const q = (extra: Record<string, string>) => `/timesheets?${new URLSearchParams({ from, to, show, ...extra })}`;
  const exportQ = (format: string, approvedOnly: boolean) =>
    `/timesheets/export?${new URLSearchParams({ from, to, format, approved: approvedOnly ? "1" : "0" })}`;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Timesheets</h1>

      <div className="card space-y-3">
        <form className="flex flex-wrap items-end gap-2">
          <div><label className="label">From</label><input type="date" name="from" defaultValue={from} className="input" /></div>
          <div><label className="label">To</label><input type="date" name="to" defaultValue={to} className="input" /></div>
          <input type="hidden" name="show" value={show} />
          <button className="btn">Show</button>
          <div className="flex flex-wrap gap-2 text-sm ml-2">
            {presets.map(([label, f, t]) => <Link key={label} href={`/timesheets?from=${f}&to=${t}`} className="underline">{label}</Link>)}
          </div>
        </form>
        <div className="flex flex-wrap gap-4 text-sm">
          <span>{all.length} shifts</span>
          <span className="text-green-700">Approved: {approvedHours.toFixed(2)} hrs · {money(approvedPay)}</span>
          <span className={toApprove.length ? "text-amber-700 font-medium" : ""}>{toApprove.length} ready to approve</span>
          <span className={needsFix.length ? "text-red-600 font-medium" : ""}>{needsFix.length} missing a clock-in or clock-out</span>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="font-medium">Payroll export:</span>
          <a className="underline" href={exportQ("xlsx", true)}>Excel, approved only</a>
          <a className="underline" href={exportQ("csv", true)}>CSV, approved only</a>
          <a className="underline text-slate-500" href={exportQ("xlsx", false)}>Excel, everything</a>
          <Link className="underline ml-auto" href="/timesheets/compare">Pilot check: compare with Ubeya</Link>
        </div>
      </div>

      <div className="flex gap-2 text-sm">
        {[["all", "All"], ["approve", `Ready to approve (${toApprove.length})`], ["fix", `Needs fixing (${needsFix.length})`], ["approved", "Approved"]].map(([k, label]) => (
          <Link key={k} href={q({ show: k })} className={`px-3 py-1.5 rounded ${show === k ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{label}</Link>
        ))}
      </div>

      <form action={approve} id="approve-form" />
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left">
            <tr>
              <th className="p-2"></th><th className="p-2">Date</th><th className="p-2">Staff</th><th className="p-2">Site</th>
              <th className="p-2">Rostered</th><th className="p-2">Clock in</th><th className="p-2">Clock out</th><th className="p-2">Break</th>
              <th className="p-2">Hours</th><th className="p-2">Pay</th><th className="p-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = `${r.shiftId}:${r.profileId}`;
              const ended = Date.parse(r.rosteredEnd) < now;
              return (
                <tr key={k} className="border-t align-top">
                  <td className="p-2">{r.hours !== null && !r.approved && <input type="checkbox" name="rows" value={k} form="approve-form" defaultChecked />}</td>
                  <td className="p-2 whitespace-nowrap">{fmtDay(r.rosteredStart)}</td>
                  <td className="p-2"><Link className="underline" href={`/staff/${r.profileId}`}>{r.firstName} {r.lastName}</Link></td>
                  <td className="p-2"><Link className="underline" href={`/shifts/${r.shiftId}`}>{r.site}</Link><div className="text-slate-500">{r.client} · {r.position}</div></td>
                  <td className="p-2 whitespace-nowrap">{fmtTime(r.rosteredStart)}–{fmtTime(r.rosteredEnd)}</td>
                  <td className="p-2 whitespace-nowrap">{r.clockIn ? fmtTime(r.clockIn) : <span className="text-red-600">{ended ? "None" : "–"}</span>}{r.originalIn && r.clockIn !== r.originalIn && <div className="text-xs text-slate-500 line-through">{fmtTime(r.originalIn)}</div>}{r.sentLate && <div className="text-[11px] text-amber-700" title="No signal at the time: clock time taken from the phone and sent later">sent later</div>}</td>
                  <td className="p-2 whitespace-nowrap">{r.clockOut ? fmtTime(r.clockOut) : <span className="text-red-600">{ended ? "None" : "–"}</span>}{r.originalOut && r.clockOut !== r.originalOut && <div className="text-xs text-slate-500 line-through">{fmtTime(r.originalOut)}</div>}</td>
                  <td className="p-2">{r.breakMinutes ? `${r.breakMinutes} min` : "–"}</td>
                  <td className="p-2 font-medium">{r.hours?.toFixed(2) ?? "–"}</td>
                  <td className="p-2">{r.hours !== null && r.rate !== null ? money(r.hours * r.rate) : r.rate === null ? <span className="text-amber-700">No rate</span> : "–"}</td>
                  <td className="p-2 min-w-48">
                    {r.approved
                      ? <div className="flex gap-2 items-center"><span className="text-green-700 font-medium">Approved</span><form action={unapprove.bind(null, k)}><button className="text-xs underline">undo</button></form></div>
                      : r.hours !== null ? <span className="text-amber-700">Ready to approve</span>
                      : ended ? <span className="text-red-600">Needs fixing</span> : <span className="text-slate-500">Upcoming</span>}
                    {r.adjustReason && <div className="text-xs text-slate-500">Changed: {r.adjustReason}</div>}
                    {!r.approved && Date.parse(r.rosteredStart) <= now && (
                      <details className="mt-1">
                        <summary className="text-xs underline cursor-pointer">Correct times</summary>
                        <form action={adjust.bind(null, k)} className="space-y-1 mt-1">
                          <div className="flex gap-1">
                            <input name="in" type="time" defaultValue={r.clockIn ? fmtTime(r.clockIn) : fmtTime(r.rosteredStart)} className="input" required />
                            <input name="out" type="time" defaultValue={r.clockOut ? fmtTime(r.clockOut) : fmtTime(r.rosteredEnd)} className="input" required />
                          </div>
                          <input name="break" type="number" min={0} defaultValue={r.breakMinutes} className="input" placeholder="Unpaid break (minutes)" />
                          <input name="reason" required className="input" placeholder="Reason, e.g. forgot to clock out" />
                          <button className="btn-secondary w-full">Save</button>
                        </form>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={11} className="p-3 text-slate-500">No shifts here for this period.</td></tr>}
          </tbody>
        </table>
      </div>
      {toApprove.length > 0 && show !== "fix" && show !== "approved" && (
        <button form="approve-form" className="btn">Approve ticked shifts</button>
      )}
      <p className="text-xs text-slate-500">Hours are worked from clock-in to clock-out, minus any unpaid break. Bank details only appear in the export for admins.</p>
    </div>
  );
}
