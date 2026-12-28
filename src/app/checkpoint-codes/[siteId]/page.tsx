import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import PrintButton from "@/app/quick-start/PrintButton";
import { requireManager } from "@/lib/auth";
import { qrText } from "@/lib/patrol";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Patrol checkpoint codes" };

/** Printable QR codes for a site's checkpoints, four to an A4 page. */
export default async function CheckpointCodes({ params }: { params: Promise<{ siteId: string }> }) {
  await requireManager();
  const { siteId } = await params;
  const supabase = await createClient();
  const { data: site } = await supabase.from("sites").select("name, client_id").eq("id", siteId).maybeSingle();
  if (!site) notFound();
  const { data, error } = await supabase.from("site_checkpoints").select("id, name, checkpoint_codes(code)").eq("site_id", siteId).is("archived_at", null).order("seq");
  if (error) throw new Error(error.message);
  const codes = await Promise.all(data.map(async (c) => ({
    ...c, svg: await QRCode.toString(qrText(c.id, (c.checkpoint_codes as unknown as { code: string }).code), { type: "svg", margin: 2 }),
  })));

  return (
    <main className="max-w-[800px] mx-auto p-6 print:p-0 text-slate-900">
      <style>{`@page { size: A4; margin: 12mm; } @media print { body { background: white; } }`}</style>
      <div className="flex items-center justify-between mb-4 print:hidden">
        <Link href={`/clients/${site.client_id}/sites/${siteId}#patrols`} className="text-sm underline">← {site.name}</Link>
        <PrintButton />
      </div>
      <p className="text-sm text-slate-600 mb-4 print:hidden">Cut these out and fix each one at its checkpoint. Don&apos;t share photos of them: anyone on the shift with a copy could scan it from elsewhere.</p>
      <div className="grid grid-cols-2 gap-4">
        {codes.map((c) => (
          <section key={c.id} className="break-inside-avoid h-[128mm] flex flex-col items-center justify-center gap-3 border border-dashed border-slate-400 bg-white p-4 text-center">
            <div className="text-2xl font-semibold break-words max-w-full">{c.name}</div>
            <div className="w-[70mm] h-[70mm] [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: c.svg }} />
            <div className="text-sm">{site.name}<br />Security patrol checkpoint. Scan with Elite Rota.</div>
          </section>
        ))}
      </div>
    </main>
  );
}
