import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime } from "@/lib/time";
import AutoRefresh from "@/components/AutoRefresh";

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireManager();
  const all = (await searchParams).show === "all";
  const supabase = await createClient();
  let q = supabase.from("incidents")
    .select("id, ref, kind, services, occurred_at, reviewed_at, shifts(sites(name, clients(name))), profiles!incidents_reporter_id_fkey(first_name, last_name)")
    .order("occurred_at", { ascending: false }).limit(200); // shortcut: newest 200 only, add paging and a site filter when there are more
  if (!all) q = q.is("reviewed_at", null);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = data as any[];

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={60} />
      <h1 className="text-2xl font-semibold">Incident reports</h1>
      <nav className="flex gap-1 text-sm">
        <Link href="/incidents" className={`tab ${all ? "" : "tab-on"}`}>To review</Link>
        <Link href="/incidents?show=all" className={`tab ${all ? "tab-on" : ""}`}>All</Link>
      </nav>
      <section className="card p-0 divide-y overflow-hidden text-sm">
        {rows.map((i) => (
          <Link key={i.id} href={`/incidents/${i.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-slate-50">
            <span className="grow min-w-0">
              <span className="font-medium">{i.kind}</span>
              <span className="block text-slate-600">{i.shifts?.sites?.name}{i.shifts?.sites?.clients?.name ? ` (${i.shifts.sites.clients.name})` : ""} · {i.profiles?.first_name} {i.profiles?.last_name}</span>
            </span>
            {i.services.length > 0 && <span className="pill pill-red">{i.services.join(", ")} called</span>}
            <span className={`pill ${i.reviewed_at ? "pill-green" : "pill-amber"}`}>{i.reviewed_at ? "Reviewed" : "To review"}</span>
            <span className="text-slate-500 tabular-nums">{fmtDay(i.occurred_at)} {fmtTime(i.occurred_at)}</span>
          </Link>
        ))}
        {!rows.length && <p className="p-4 text-slate-500">{all ? "No incidents reported yet." : "Nothing waiting to be reviewed."}</p>}
      </section>
    </div>
  );
}
