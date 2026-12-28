import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { loadSiteReport, reportPeriod } from "@/lib/siteReport";
import { createClient } from "@/lib/supabase/server";
import IncidentChoice from "./IncidentChoice";
import ReportForm from "./ReportForm";

export default async function SiteReportPage({ searchParams }: { searchParams: Promise<{ site?: string; from?: string; to?: string }> }) {
  await requireManager();
  const sp = await searchParams;
  const { from, to, problem } = reportPeriod(sp.from, sp.to);
  const supabase = await createClient();
  const { data: clients, error } = await supabase.from("clients").select("id, name, sites(id, name)").order("name").order("name", { referencedTable: "sites" });
  if (error) throw new Error(error.message);
  const siteId = clients.flatMap((c) => c.sites).find((s) => s.id === sp.site)?.id ?? "";
  const report = siteId && !problem ? await loadSiteReport(supabase, siteId, from, to) : null;
  const t = report?.totals;
  const check = report?.patrols.filter((p) => p.away) ?? [];

  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <h1 className="text-2xl font-semibold">Site report for clients</h1>
        <p className="text-sm text-slate-600">Attendance, patrols and incidents at one site, as a PDF you can email to the client.</p>
      </div>

      <form key={`${siteId}${from}${to}`} className="card grid sm:grid-cols-2 gap-3 items-end">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="site">Site</label>
          <select id="site" name="site" defaultValue={siteId} required className="input">
            <option value="">Choose a site</option>
            {clients.map((c) => c.sites.length > 0 && (
              <optgroup key={c.id} label={c.name}>{c.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
            ))}
          </select>
        </div>
        <div><label className="label" htmlFor="from">From</label><input id="from" type="date" name="from" defaultValue={from} required className="input" /></div>
        <div><label className="label" htmlFor="to">To</label><input id="to" type="date" name="to" defaultValue={to} required className="input" /></div>
        <button className="btn-secondary justify-self-start">Show site</button>
        {problem && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{problem}</p>}
      </form>

      {report && t && (t.shifts === 0 && !report.incidents.length ? (
        <p className="card text-sm text-slate-600">No shifts had started at {report.site} between these dates.</p>
      ) : (
        <ReportForm key={`report-${siteId}${from}${to}`} fileName={`Site report - ${report.site} - ${from} to ${to}.pdf`.replace(/[\\/:*?"<>|]/g, "-")}>
          <input type="hidden" name="site" value={siteId} /><input type="hidden" name="from" value={from} /><input type="hidden" name="to" value={to} />
          <section className="card space-y-2 text-sm">
            <h2 className="font-semibold text-base">Attendance and patrols</h2>
            <p>{t.shifts} {t.shifts === 1 ? "shift" : "shifts"}, {t.hours} hours worked, {t.late} late {t.late === 1 ? "arrival" : "arrivals"}.
              {report.patrols.length > 0 ? ` ${t.reached} patrol checkpoints reached, ${t.missed} missed.` : " No patrols, so that part is left out."}</p>
            {t.noClockIn + t.noClockOut + t.unfilled > 0 && (
              <p className="rounded-lg bg-amber-50 p-3">The client will also see {[
                t.noClockIn && `${t.noClockIn} with no clock-in`, t.noClockOut && `${t.noClockOut} with no clock-out`, t.unfilled && `${t.unfilled} unfilled ${t.unfilled === 1 ? "place" : "places"}`,
              ].filter(Boolean).join(", ")}. If a clock time is wrong, correct it in <Link href={`/timesheets?${new URLSearchParams({ from, to })}`} className="underline">Timesheets</Link> first.</p>
            )}
            {check.length > 0 && (
              <p className="rounded-lg bg-amber-50 p-3">{t.away} checkpoint {t.away === 1 ? "visit was" : "visits were"} recorded with the phone away from the site. The report counts them as reached and doesn&apos;t mention this. Check: {check.map((p, n) => (
                <span key={p.id}>{n > 0 && ", "}<Link href={`/shifts/${p.id}#patrols`} className="underline">shift {n + 1}</Link></span>
              ))}.</p>
            )}
          </section>

          <section className="card text-sm">
            <h2 className="font-semibold text-base">Incidents</h2>
            {report.incidents.length ? (
              <>
                <p className="text-slate-600">Tick the ones to include. The client sees the type, time, place and emergency services on each line, plus whatever you write below it. Leave out names and anything that could identify a member of the public. Unticked incidents aren&apos;t mentioned in the report.</p>
                <ul className="divide-y">{report.incidents.map((i) => <IncidentChoice key={i.id} i={i} />)}</ul>
              </>
            ) : <p className="text-slate-600">None reported between these dates.</p>}
          </section>

          <p className="text-sm text-slate-600">The report shows officers&apos; names. It never includes pay, charge rates, contact details, office notes, photos or the people involved in an incident. Each one is recorded in the audit log.</p>
        </ReportForm>
      ))}
    </div>
  );
}
