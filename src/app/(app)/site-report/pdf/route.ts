import { requireManager } from "@/lib/auth";
import { sitePdf } from "@/lib/sitePdf";
import { loadSiteReport, reportPeriod } from "@/lib/siteReport";
import { createClient } from "@/lib/supabase/server";

const problem = (message: string, status: number) =>
  new Response(message, { status, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });

export async function POST(req: Request) {
  await requireManager();
  const form = await req.formData();
  const siteId = String(form.get("site") ?? "");
  const { from, to, problem: badDates } = reportPeriod(form.get("from"), form.get("to"));
  if (!/^[0-9a-f-]{36}$/i.test(siteId)) return problem("Choose a site, then try again.", 400);
  if (badDates) return problem(badDates, 400);

  const supabase = await createClient();
  const report = await loadSiteReport(supabase, siteId, from, to);
  if (!report) return problem("That site wasn't found.", 404);
  const chosen = new Set(form.getAll("incident").map(String));
  const incidents = report.incidents.filter((i) => chosen.has(i.id))
    .map((incident) => ({ incident, text: String(form.get(`text_${incident.id}`) ?? "").trim().slice(0, 4000) }));
  const pdf = await sitePdf(report, from, to, incidents);
  // Nothing leaves the system without a record of it
  const { error } = await supabase.rpc("log_site_report", { p_site: siteId, p_from: from, p_to: to, p_incidents: incidents.map((i) => i.incident.ref) });
  if (error) return problem("The report couldn't be recorded in the audit log, so it wasn't produced. Please try again.", 500);
  return new Response(new Uint8Array(pdf), { headers: { "Cache-Control": "no-store", "Content-Type": "application/pdf" } });
}
