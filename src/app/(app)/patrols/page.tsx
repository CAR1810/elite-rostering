import Link from "next/link";
import AutoRefresh from "@/components/AutoRefresh";
import { requireManager } from "@/lib/auth";
import { PATROL_SELECT, patrolRounds, patrolTotals, type Checkpoint, type Visit } from "@/lib/patrol";
import { createClient } from "@/lib/supabase/server";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc } from "@/lib/time";

/** Every shift with patrols on one day, and how many checkpoints were done or missed. */
export default async function PatrolsPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  await requireManager();
  const today = londonDate(new Date());
  const asked = (await searchParams).day;
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && !isNaN(Date.parse(asked)) ? asked : today;
  const supabase = await createClient();
  const { data, error } = await supabase.from("shifts").select(PATROL_SELECT)
    .gt("patrol_every_mins", 0).neq("status", "cancelled")
    .gt("ends_at", londonToUtc(day, "00:00").toISOString()).lt("starts_at", londonToUtc(addDays(day, 1), "00:00").toISOString())
    .order("starts_at");
  if (error) throw new Error(error.message);
  const now = Date.now();
  const rows = data.map((s) => {
    const site = s.sites as unknown as { name: string; site_checkpoints: Checkpoint[] };
    const visits = s.checkpoint_visits as unknown as Visit[];
    return { ...s, site: site.name, totals: patrolTotals(patrolRounds(s, site.site_checkpoints, visits, now)), check: visits.filter((v) => !v.scanned || v.away).length };
  }).filter((r) => r.totals.done + r.totals.missed + r.totals.due > 0);

  return (
    <div className="space-y-4">
      {day === today && <AutoRefresh seconds={60} />}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold grow">Patrols</h1>
        <Link href={`/patrols?day=${addDays(day, -1)}`} className="btn-secondary">← Day before</Link>
        <Link href="/patrols" className="btn-secondary">Today</Link>
        <Link href={`/patrols?day=${addDays(day, 1)}`} className="btn-secondary">Day after →</Link>
      </div>
      <h2 className="font-semibold">{fmtDay(`${day}T12:00:00Z`)}</h2>
      {rows.length ? (
        <ul className="card p-0 divide-y">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/shifts/${r.id}#patrols`} className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm hover:bg-slate-50">
                <span className="grow"><b>{r.site}</b><span className="block text-slate-600 tabular-nums">{fmtDay(r.starts_at)}, {fmtTime(r.starts_at)}–{fmtTime(r.ends_at)}</span></span>
                {r.totals.missed > 0 && <span className="pill pill-red">{r.totals.missed} missed</span>}
                {r.check > 0 && <span className="pill pill-amber">{r.check} to check</span>}
                <span className="pill pill-green">{r.totals.done} done</span>
                {r.totals.due > 0 && <span className="pill">{r.totals.due} to come</span>}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="card text-sm text-slate-600">No patrols on this day. To set them up, open a site under <Link href="/clients" className="underline">Clients</Link> and add its checkpoints.</p>
      )}
      <p className="text-sm text-slate-600">&quot;To check&quot; means a checkpoint was ticked by hand instead of scanned, or the phone was away from the site.</p>
    </div>
  );
}
