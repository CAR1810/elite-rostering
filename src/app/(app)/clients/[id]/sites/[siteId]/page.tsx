import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import SiteFields from "@/components/SiteFields";
import { updateSite } from "../../../actions";

export default async function EditSite({ params }: { params: Promise<{ id: string; siteId: string }> }) {
  await requireManager();
  const { id, siteId } = await params;
  const supabase = await createClient();
  const [{ data: site }, { data: positions }] = await Promise.all([
    supabase.from("sites").select("*, clients(name)").eq("id", siteId).eq("client_id", id).maybeSingle(),
    supabase.from("positions").select("id, name").order("name"),
  ]);
  if (!site) notFound();

  return (
    <div className="space-y-4">
      <Link href={`/clients/${id}`} className="text-sm underline">← {site.clients?.name}</Link>
      <form action={updateSite.bind(null, id, siteId)} className="card space-y-3">
        <h1 className="text-xl font-semibold">Edit site</h1>
        <SiteFields site={site} positions={positions ?? []} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={site.active} /> Active site (untick to hide it when posting shifts)</label>
        <button className="btn">Save site</button>
      </form>
    </div>
  );
}
