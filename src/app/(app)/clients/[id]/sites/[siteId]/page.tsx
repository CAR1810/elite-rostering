import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import SitePatrol from "@/components/SitePatrol";
import SiteFields from "@/components/SiteFields";
import { saveSiteRates, updateSite } from "../../../actions";

export default async function EditSite({ params, searchParams }: { params: Promise<{ id: string; siteId: string }>; searchParams: Promise<{ rates?: string }> }) {
  const { rates: saved } = await searchParams;
  await requireManager();
  const { id, siteId } = await params;
  const supabase = await createClient();
  const [{ data: site }, { data: positions }, { data: rates }] = await Promise.all([
    supabase.from("sites").select("*, clients(name)").eq("id", siteId).eq("client_id", id).maybeSingle(),
    supabase.from("positions").select("id, name").order("name"),
    supabase.from("site_rates").select("position_id, charge_rate, pay_rate").eq("site_id", siteId),
  ]);
  const rateFor = (pid: string | null) => (rates ?? []).find((r) => r.position_id === pid);
  const margin = (c?: number | null, p?: number | null) =>
    c != null && p != null && Number(c) > 0 ? `£${(Number(c) - Number(p)).toFixed(2)}/hr (${(((Number(c) - Number(p)) / Number(c)) * 100).toFixed(1)}%)` : "–";
  if (!site) notFound();

  return (
    <div className="space-y-4">
      <Link href={`/clients/${id}`} className="block w-fit text-sm underline">← {site.clients?.name}</Link>
      <form action={updateSite.bind(null, id, siteId)} className="card space-y-3">
        <h1 className="text-xl font-semibold">Edit site</h1>
        <SiteFields site={site} positions={positions ?? []} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={site.active} /> Active site (untick to hide it when posting shifts)</label>
        <button className="btn">Save site</button>
      </form>

      <SitePatrol clientId={id} siteId={siteId} every={site.patrol_every_mins} />

      <form action={saveSiteRates.bind(null, id, siteId)} className="card space-y-3">
        <h2 className="font-semibold">Rates for this site</h2>
        <p className="text-sm text-slate-600">
          Only managers and admins can see these. New shifts at this site use the role&apos;s rates, or the &quot;Any role&quot; rates if a role has none.
          Changing rates doesn&apos;t change shifts already posted.
        </p>
        {saved && <p className="text-sm text-green-700">Rates saved.</p>}
        <div className="overflow-x-auto">
        <table className="w-full min-w-md text-sm">
          <thead className="text-left"><tr><th className="py-1">Role</th><th>Charge to client (£/hr)</th><th>Pay to officer (£/hr)</th><th>Margin</th></tr></thead>
          <tbody>
            {[{ id: "any", name: "Any role" }, ...(positions ?? [])].map((p) => {
              const r = rateFor(p.id === "any" ? null : p.id);
              return (
                <tr key={p.id} className="border-t">
                  <td className="py-1 pr-2">{p.name}{p.id !== "any" && <input type="hidden" name="position_ids" value={p.id} />}</td>
                  <td className="pr-2"><input name={`charge_${p.id}`} type="number" step="0.01" min={0} defaultValue={r?.charge_rate ?? ""} className="input" /></td>
                  <td className="pr-2"><input name={`pay_${p.id}`} type="number" step="0.01" min={0} defaultValue={r?.pay_rate ?? ""} className="input" /></td>
                  <td className="text-slate-600 whitespace-nowrap">{margin(r?.charge_rate, r?.pay_rate)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        <button className="btn">Save rates</button>
      </form>
    </div>
  );
}
