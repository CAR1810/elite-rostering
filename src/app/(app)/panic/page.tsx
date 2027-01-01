import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime } from "@/lib/time";
import AutoRefresh from "@/components/AutoRefresh";
import { answerPanic, closePanic } from "./actions";

const first = (p: { first_name: string } | null) => p?.first_name ?? "A manager";

export default async function PanicPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireManager();
  const all = (await searchParams).show === "all";
  const supabase = await createClient();
  let q = supabase.from("panic_alerts")
    .select("*, shifts(sites(name, address, postcode)), officer:profiles!panic_alerts_profile_id_fkey(first_name, last_name, phone), answered:profiles!panic_alerts_acknowledged_by_fkey(first_name), closed:profiles!panic_alerts_closed_by_fkey(first_name)")
    .order("raised_at", { ascending: false }).limit(200); // shortcut: newest 200 only, add paging when there are more
  if (!all) q = q.is("closed_at", null);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = data as any[];

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={10} />
      <h1 className="text-2xl font-semibold">Panic alerts</h1>
      <nav className="flex gap-1 text-sm">
        <Link href="/panic" className={`tab ${all ? "" : "tab-on"}`}>Open</Link>
        <Link href="/panic?show=all" className={`tab ${all ? "tab-on" : ""}`}>All</Link>
      </nav>
      {rows.map((a) => {
        const site = a.shifts?.sites;
        const live = !a.closed_at;
        return (
          <section key={a.id} className={`card space-y-3 ${live ? "border-red-300 bg-red-50" : ""}`}>
            <div>
              <h2 className="text-lg font-semibold">{a.officer?.first_name} {a.officer?.last_name}</h2>
              <p><Link href={`/shifts/${a.shift_id}`} className="underline">{site?.name}</Link>, {[site?.address, site?.postcode].filter(Boolean).join(", ")}</p>
              <p className="text-sm text-slate-600">{a.fall ? "Fall detected by their phone" : "Pressed"} {fmtDay(a.raised_at)} at {fmtTime(a.raised_at)}</p>
            </div>
            {live && a.fall && !a.safe_at && <p className="font-medium">They may be hurt and unable to answer. If you can&apos;t reach them, send someone or call 999.</p>}
            {a.safe_at && <p className="text-sm font-medium text-amber-800">Officer pressed &quot;I&apos;m safe&quot; at {fmtTime(a.safe_at)}.{live && " Speak to them to be sure before closing this."}</p>}
            {a.acknowledged_at && <p className="text-sm font-medium text-green-800">{first(a.answered)} answered at {fmtTime(a.acknowledged_at)}.</p>}
            {live && (
              <div className="flex flex-wrap gap-2">
                {!a.acknowledged_at && <form action={answerPanic.bind(null, a.id)}><button className="btn py-3 bg-red-600 hover:bg-red-700">I&apos;m dealing with this</button></form>}
                {a.officer?.phone && <a href={`tel:${a.officer.phone}`} className="btn-secondary py-3">Call {a.officer.phone}</a>}
                {a.lat !== null && <a href={`https://www.google.com/maps/search/?api=1&query=${a.lat},${a.lng}`} target="_blank" rel="noopener noreferrer" className="btn-secondary py-3">Where they were at the time{a.accuracy_m !== null && ` (within ${a.accuracy_m} m)`}</a>}
              </div>
            )}
            {live && a.lat === null && <p className="text-sm">No location from their phone. Use the site address above.</p>}
            {live ? (
              <form action={closePanic.bind(null, a.id)} className="space-y-2 border-t border-red-200 pt-3">
                <label className="block"><span className="label">What happened?</span>
                  <textarea name="outcome" required maxLength={2000} rows={2} className="input" placeholder="For example: spoke to them, police attended, officer unhurt" />
                </label>
                <button className="btn-secondary">Close alert</button>
              </form>
            ) : <p className="text-sm">Closed by {first(a.closed)} on {fmtDay(a.closed_at)} at {fmtTime(a.closed_at)}: {a.outcome}</p>}
          </section>
        );
      })}
      {!rows.length && <p className="card text-sm text-slate-500">{all ? "No panic or fall alerts yet." : "No open alerts."}</p>}
    </div>
  );
}
