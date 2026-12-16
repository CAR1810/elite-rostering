import Link from "next/link";
import { Fragment } from "react";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, fmtDay, hoursBetween, londonDate, weekStart } from "@/lib/time";
import { defaultPeriod, loadTimesheet } from "@/lib/timesheets";

const money = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (profit: number, charge: number) => (charge > 0 ? `${((profit / charge) * 100).toFixed(1)}%` : "–");

type Line = { hours: number; charge: number; pay: number; shifts: number };
const empty = (): Line => ({ hours: 0, charge: 0, pay: 0, shifts: 0 });
const add = (a: Line, b: Line) => { a.hours += b.hours; a.charge += b.charge; a.pay += b.pay; a.shifts += b.shifts; };

export default async function FinancialsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; basis?: string }> }) {
  await requireManager();
  const sp = await searchParams;
  const def = defaultPeriod();
  const from = sp.from || def.from, to = sp.to || def.to;
  const basis = sp.basis === "forecast" ? "forecast" : "approved";
  const supabase = await createClient();

  const rows = await loadTimesheet(supabase, from, to);
  const ids = [...new Set(rows.map((r) => r.shiftId))];
  const { data: charges } = ids.length ? await supabase.from("shift_charges").select("shift_id, charge_rate").in("shift_id", ids) : { data: [] };
  const chargeOf = new Map((charges ?? []).map((c) => [c.shift_id, c.charge_rate != null ? Number(c.charge_rate) : null]));

  const counted = rows.filter((r) => (basis === "approved" ? r.approved : true));
  const missing: typeof rows = [];
  const total = empty();
  const byClient = new Map<string, { line: Line; sites: Map<string, Line & { roles: Map<string, Line> }> }>();
  for (const r of counted) {
    // Approved: hours as approved. Forecast: worked hours where known, otherwise rostered hours.
    const hours = r.hours ?? hoursBetween(r.rosteredStart, r.rosteredEnd);
    const chargeRate = chargeOf.get(r.shiftId) ?? null;
    if (chargeRate === null || r.rate === null) missing.push(r);
    const l: Line = { hours, charge: hours * (chargeRate ?? 0), pay: hours * (r.rate ?? 0), shifts: 1 };
    add(total, l);
    const c = byClient.get(r.client) ?? { line: empty(), sites: new Map() };
    add(c.line, l);
    const s = c.sites.get(r.site) ?? Object.assign(empty(), { roles: new Map<string, Line>() });
    add(s, l);
    const role = s.roles.get(r.position) ?? empty();
    add(role, l);
    s.roles.set(r.position, role);
    c.sites.set(r.site, s);
    byClient.set(r.client, c);
  }
  const profit = total.charge - total.pay;
  const clients = [...byClient.entries()].sort((a, b) => b[1].line.charge - a[1].line.charge);

  const today = londonDate(new Date());
  const thisWeek = weekStart(today);
  const lastMonthEnd = addDays(`${today.slice(0, 7)}-01`, -1);
  const presets = [
    ["This week", thisWeek, today], ["Last week", addDays(thisWeek, -7), addDays(thisWeek, -1)],
    ["This month", `${today.slice(0, 7)}-01`, today], ["Last month", `${lastMonthEnd.slice(0, 7)}-01`, lastMonthEnd],
    ["Next 4 weeks", today, addDays(today, 28)],
  ];
  const href = (extra: Record<string, string>) => `/financials?${new URLSearchParams({ from, to, basis, ...extra })}`;
  const Cells = ({ l }: { l: Line }) => (
    <>
      <td className="p-2 text-right">{l.shifts}</td>
      <td className="p-2 text-right">{l.hours.toFixed(2)}</td>
      <td className="p-2 text-right">{money(l.charge)}</td>
      <td className="p-2 text-right">{money(l.pay)}</td>
      <td className={`p-2 text-right font-medium ${l.charge - l.pay < 0 ? "text-red-600" : ""}`}>{money(l.charge - l.pay)}</td>
      <td className="p-2 text-right">{pct(l.charge - l.pay, l.charge)}</td>
    </>
  );

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Financials</h1>
      <p className="text-sm text-slate-600">Managers and admins only. Officers can&apos;t see charge rates or margins.</p>

      <div className="card space-y-3">
        <form className="flex flex-wrap items-end gap-2">
          <div><label className="label">From</label><input type="date" name="from" defaultValue={from} className="input" /></div>
          <div><label className="label">To</label><input type="date" name="to" defaultValue={to} className="input" /></div>
          <input type="hidden" name="basis" value={basis} />
          <button className="btn">Show</button>
          <div className="flex flex-wrap gap-2 text-sm ml-2">
            {presets.map(([label, f, t]) => <Link key={label} href={`/financials?${new URLSearchParams({ from: f, to: t, basis })}`} className="underline">{label}</Link>)}
          </div>
        </form>
        <div className="flex gap-2 text-sm">
          <Link href={href({ basis: "approved" })} className={`px-3 py-1.5 rounded ${basis === "approved" ? "bg-slate-900 text-white" : "bg-slate-100"}`}>Approved timesheets</Link>
          <Link href={href({ basis: "forecast" })} className={`px-3 py-1.5 rounded ${basis === "forecast" ? "bg-slate-900 text-white" : "bg-slate-100"}`}>Forecast (all booked shifts)</Link>
        </div>
        <p className="text-xs text-slate-500">
          {basis === "approved"
            ? "Only shifts whose timesheets have been approved, using approved hours."
            : "Every booked shift in the period: worked hours where known, otherwise rostered hours."}
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card"><div className="text-sm text-slate-600">Charged to clients</div><div className="text-2xl font-semibold">{money(total.charge)}</div></div>
        <div className="card"><div className="text-sm text-slate-600">Paid to officers</div><div className="text-2xl font-semibold">{money(total.pay)}</div></div>
        <div className="card"><div className="text-sm text-slate-600">Gross profit</div><div className={`text-2xl font-semibold ${profit < 0 ? "text-red-600" : "text-green-700"}`}>{money(profit)}</div></div>
        <div className="card"><div className="text-sm text-slate-600">Margin</div><div className="text-2xl font-semibold">{pct(profit, total.charge)}</div><div className="text-xs text-slate-500">{total.hours.toFixed(2)} hours, {total.shifts} shifts</div></div>
      </div>

      {missing.length > 0 && (
        <div className="card bg-amber-50 border-amber-300 text-sm space-y-1">
          <b>{missing.length} shifts are missing a charge or pay rate</b>, so the totals above are understated. Set rates on the site, or on each shift:
          <ul className="list-disc ml-5">
            {missing.slice(0, 10).map((r) => (
              <li key={r.shiftId + r.profileId}><Link className="underline" href={`/shifts/${r.shiftId}`}>{fmtDay(r.rosteredStart)} · {r.site}</Link> ({chargeOf.get(r.shiftId) == null ? "no charge rate" : "no pay rate"})</li>
            ))}
          </ul>
        </div>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left">
            <tr><th className="p-2">Client / site / role</th><th className="p-2 text-right">Shifts</th><th className="p-2 text-right">Hours</th><th className="p-2 text-right">Charged</th><th className="p-2 text-right">Paid</th><th className="p-2 text-right">Profit</th><th className="p-2 text-right">Margin</th></tr>
          </thead>
          <tbody>
            {clients.map(([client, c]) => (
              <Fragment key={client}>
                <tr className="border-t bg-slate-50 font-semibold"><td className="p-2">{client || "No client"}</td><Cells l={c.line} /></tr>
                {[...c.sites.entries()].sort((a, b) => b[1].charge - a[1].charge).map(([site, s]) => (
                  <Fragment key={site}>
                    <tr className="border-t"><td className="p-2 pl-6">{site}</td><Cells l={s} /></tr>
                    {s.roles.size > 1 && [...s.roles.entries()].map(([role, l]) => (
                      <tr key={client + site + role} className="text-slate-500"><td className="p-2 pl-10">{role}</td><Cells l={l} /></tr>
                    ))}
                  </Fragment>
                ))}
              </Fragment>
            ))}
            {!clients.length && <tr><td colSpan={7} className="p-3 text-slate-500">No {basis === "approved" ? "approved " : ""}shifts in this period.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Charged and paid use the same hours. Pay excludes employer costs such as National Insurance, pension and holiday pay.</p>
    </div>
  );
}
