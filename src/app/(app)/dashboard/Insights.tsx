import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { LATE_MINUTES, loadInsightShifts, summarise, WEEKS } from "@/lib/insights";
import { addDays, fmtDay } from "@/lib/time";

const pounds = (n: number) => `${n < 0 ? "-" : ""}£${Math.abs(Math.round(n)).toLocaleString("en-GB")}`;
const margin = (m: { charge: number; pay: number }) => (m.charge > 0 ? `${(((m.charge - m.pay) / m.charge) * 100).toFixed(1)}%` : "–");
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const CHARGED = "#2a78d6", PAID = "#eb6834"; // checked for colour-blind separation

/** Round number at or above n, for the top of an axis. */
function niceMax(n: number) {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 3, 4, 5, 6, 8, 10].find((x) => x * p >= n)! * p;
}

function Change({ now, before, goodWhenUp }: { now: number; before: number; goodWhenUp?: boolean }) {
  const diff = Math.round(now) - Math.round(before);
  if (!diff) return <div className="text-xs text-slate-500">Same as last week</div>;
  const tone = goodWhenUp ? (diff > 0 ? "text-green-700" : "text-red-700") : "text-slate-500";
  return <div className={`text-xs ${tone}`}>{diff > 0 ? "▲" : "▼"} {pounds(Math.abs(diff))} {diff > 0 ? "more" : "less"} than last week</div>;
}

function Chart({ title, note, children, head, rows }: { title: string; note: string; children: React.ReactNode; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className="card flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-xs text-slate-500">{note}</p>
      </div>
      {children}
      <details className="mt-auto text-sm">
        <summary className="cursor-pointer text-xs text-slate-600 underline">Show as a table</summary>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-xs tabular-nums">
            <thead><tr>{head.map((h, i) => <th key={h} className={`py-1 ${i ? "pl-2 text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r[0]} className="border-t border-slate-200">{r.map((c, i) => <td key={i} className={`py-1 ${i ? "pl-2 text-right" : ""}`}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

const Key = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />{children}</span>
);

/** Shown on hover and on keyboard focus or tap. */
function Tip({ side, children }: { side: "left" | "right"; children: React.ReactNode }) {
  return (
    <div className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-left text-xs text-white group-hover:block group-focus:block ${side === "left" ? "left-0" : "right-0"}`}>
      {children}
    </div>
  );
}

/** Columns above a baseline, with a light grid line at the top and middle of the scale. */
function Plot({ max, format, children }: { max: number; format: (n: number) => string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <div aria-hidden className="flex h-40 flex-col justify-between text-right text-xs leading-none text-slate-500 tabular-nums">
        <span>{format(max)}</span><span>{max % 2 && max < 10 ? "" : format(max / 2)}</span><span>{format(0)}</span>
      </div>
      <div className="relative min-w-0 grow">
        <div aria-hidden className="absolute inset-x-0 top-0 h-40">
          <div className="absolute inset-x-0 top-0 border-t border-slate-100" />
          <div className="absolute inset-x-0 top-1/2 border-t border-slate-100" />
          <div className="absolute inset-x-0 bottom-0 border-t border-slate-300" />
        </div>
        <div className="relative flex">{children}</div>
      </div>
    </div>
  );
}

export default async function Insights() {
  let data;
  try {
    data = summarise(await loadInsightShifts(await createClient()));
  } catch (e) {
    console.error("Dashboard figures failed to load", e);
    return <div className="card text-sm text-slate-600">The figures couldn&apos;t be loaded. Refresh the page to try again.</div>;
  }
  const { weeks, cover, clients, clock, missingRates } = data;
  const [last, week] = weeks.slice(-2);
  const top = niceMax(Math.max(...weeks.flatMap((w) => [w.charge, w.pay])));
  const coverTop = niceMax(Math.max(...cover.map((d) => d.needed)));
  const clientTop = Math.max(...clients.map((c) => c.charge), 1);
  const due = clock.onTime + clock.late + clock.missing;
  const parts = [
    { label: "On time", n: clock.onTime, color: "#15803d" },
    { label: `Over ${LATE_MINUTES} min late`, n: clock.late, color: "#f59e0b" },
    { label: "No clock-in", n: clock.missing, color: "#dc2626" },
  ];
  const short = cover.reduce((n, d) => n + d.needed - d.filled, 0);
  const href = (from: string) => `/financials?${new URLSearchParams({ from, to: addDays(week.start, 6), basis: "forecast" })}`;
  const profit = week.charge - week.pay;

  return (
    <section aria-labelledby="figures" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="figures" className="text-lg font-semibold">This week&apos;s figures</h2>
        <Link href={href(week.start)} className="text-sm underline">Full financials</Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="card p-4"><div className="text-sm text-slate-600">Charged to clients</div><div className="text-2xl font-semibold">{pounds(week.charge)}</div><Change now={week.charge} before={last.charge} goodWhenUp /></div>
        <div className="card p-4"><div className="text-sm text-slate-600">Paid to officers</div><div className="text-2xl font-semibold">{pounds(week.pay)}</div><Change now={week.pay} before={last.pay} /></div>
        <div className="card p-4"><div className="text-sm text-slate-600">Gross profit</div><div className={`text-2xl font-semibold ${profit < 0 ? "text-red-600" : ""}`}>{pounds(profit)}</div><Change now={profit} before={last.charge - last.pay} goodWhenUp /></div>
        <div className="card p-4"><div className="text-sm text-slate-600">Margin</div><div className="text-2xl font-semibold">{margin(week)}</div><div className="text-xs text-slate-500">Last week {margin(last)}</div></div>
      </div>
      <p className="text-xs text-slate-500">
        Monday to Sunday, including shifts booked for later this week. Uses worked hours where known, otherwise rostered hours, so it can differ from approved timesheets.
        {missingRates > 0 && <span className="text-amber-800"> {missingRates} booked {missingRates === 1 ? "shift has" : "shifts have"} no charge or pay rate, so the money figures are incomplete. <Link href={href(weeks[0].start)} className="underline">See which</Link></span>}
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Chart title="Charged and paid each week" note={`Last ${WEEKS} weeks, by the Monday they start`}
          head={["Week of", "Charged", "Paid", "Profit", "Margin", "Hours"]}
          rows={weeks.map((w) => [shortDay(w.start), pounds(w.charge), pounds(w.pay), pounds(w.charge - w.pay), margin(w), w.hours.toFixed(1)])}>
          <div className="flex gap-4 text-xs text-slate-600"><Key color={CHARGED}>Charged to clients</Key><Key color={PAID}>Paid to officers</Key></div>
          <Plot max={top} format={(n) => (n && top >= 10000 ? `£${n / 1000}K` : pounds(n))}>
            {weeks.map((w, i) => (
              <div key={w.start} tabIndex={0} role="img" className="group relative min-w-0 flex-1 rounded"
                aria-label={`Week of ${shortDay(w.start)}: charged ${pounds(w.charge)}, paid ${pounds(w.pay)}, profit ${pounds(w.charge - w.pay)}`}>
                <Tip side={i < WEEKS / 2 ? "left" : "right"}>
                  <div className="text-slate-300">Week of {shortDay(w.start)}</div>
                  <div><b>{pounds(w.charge)}</b> charged</div><div><b>{pounds(w.pay)}</b> paid</div><div><b>{pounds(w.charge - w.pay)}</b> profit, {margin(w)}</div>
                </Tip>
                <div className="flex h-40 items-end justify-center gap-0.5 px-[3px] group-hover:opacity-80">
                  <div className="w-full max-w-4 rounded-t" style={{ height: `${(w.charge / top) * 100}%`, background: CHARGED }} />
                  <div className="w-full max-w-4 rounded-t" style={{ height: `${(w.pay / top) * 100}%`, background: PAID }} />
                </div>
                <div className="mt-1 text-center text-[11px] leading-tight text-slate-600">{shortDay(w.start).split(" ").map((t) => <span key={t} className="block sm:inline">{t} </span>)}</div>
              </div>
            ))}
          </Plot>
        </Chart>

        <Chart title="Cover for the next 7 days" note={short ? `${short} ${short === 1 ? "place" : "places"} still to fill` : cover.some((d) => d.needed) ? "Every place is filled" : "No shifts posted"}
          head={["Day", "Needed", "Filled", "Still to fill"]}
          rows={cover.map((d) => [fmtDay(`${d.date}T12:00:00Z`), d.needed, d.filled, d.needed - d.filled])}>
          <div className="flex gap-4 text-xs text-slate-600"><Key color={CHARGED}>Filled</Key><Key color="#dc2626">Still to fill</Key></div>
          <Plot max={coverTop} format={String}>
            {cover.map((d, i) => {
              const gap = d.needed - d.filled;
              return (
                <div key={d.date} tabIndex={0} role="img" className="group relative min-w-0 flex-1 rounded"
                  aria-label={`${fmtDay(`${d.date}T12:00:00Z`)}: ${d.filled} of ${d.needed} places filled`}>
                  <Tip side={i < 4 ? "left" : "right"}><div className="text-slate-300">{fmtDay(`${d.date}T12:00:00Z`)}</div><b>{d.filled} of {d.needed}</b> places filled</Tip>
                  <div className="mx-auto flex h-40 max-w-6 flex-col justify-end gap-0.5 group-hover:opacity-80">
                    {gap > 0 && <div className="rounded-t bg-red-600" style={{ height: `${(gap / coverTop) * 100}%` }} />}
                    {d.filled > 0 && <div className={gap ? "" : "rounded-t"} style={{ height: `${(d.filled / coverTop) * 100}%`, background: CHARGED }} />}
                  </div>
                  <div className="mt-1 text-center text-[11px] leading-tight text-slate-600">{fmtDay(`${d.date}T12:00:00Z`).split(/,? /).slice(0, 2).join(" ")}</div>
                </div>
              );
            })}
          </Plot>
        </Chart>

        <Chart title="Charged by client" note={`Last ${WEEKS} weeks`}
          head={["Client", "Charged", "Paid", "Profit", "Margin"]}
          rows={clients.map((c) => [c.name, pounds(c.charge), pounds(c.pay), pounds(c.charge - c.pay), margin(c)])}>
          {clients.length ? (
            <ul className="space-y-3 text-sm">
              {clients.map((c) => (
                <li key={c.name}>
                  <div className="flex justify-between gap-3"><span className="truncate">{c.name}</span><span className="font-medium tabular-nums">{pounds(c.charge)}</span></div>
                  <div className="mt-1 h-2.5 rounded-r" style={{ width: `${(c.charge / clientTop) * 100}%`, background: CHARGED }} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No booked shifts in this period.</p>}
        </Chart>

        <Chart title="Clocking in on time" note={`Shifts started in the last ${WEEKS} weeks`}
          head={["Clock-in", "Shifts", "Share"]}
          rows={parts.map((p) => [p.label, p.n, due ? `${Math.round((p.n / due) * 100)}%` : "–"])}>
          {due ? (
            <>
              <div><span className="text-4xl font-semibold">{Math.round((clock.onTime / due) * 100)}%</span> <span className="text-sm text-slate-600">on time</span></div>
              <div role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(", ")} className="flex h-7 gap-0.5">
                {parts.filter((p) => p.n).map((p) => <div key={p.label} className="rounded" style={{ flexGrow: p.n, background: p.color }} />)}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">{parts.map((p) => <Key key={p.label} color={p.color}>{p.label} ({p.n})</Key>)}</div>
            </>
          ) : <p className="text-sm text-slate-500">No shifts have started in this period.</p>}
        </Chart>
      </div>
    </section>
  );
}
