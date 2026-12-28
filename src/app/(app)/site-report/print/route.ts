import { requireManager } from "@/lib/auth";
import { esc, printPage } from "@/lib/printPage";
import { loadSiteReport, reportPeriod } from "@/lib/siteReport";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime } from "@/lib/time";

const respond = (body: string, status = 200, type = "plain") =>
  new Response(body, { status, headers: { "Cache-Control": "no-store", "Content-Type": `text/${type}; charset=utf-8` } });
const uk = (d: string) => d.split("-").reverse().join("/");
const table = (head: string[], rows: string[][]) =>
  `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const when = (s: { starts_at: string; ends_at: string }) => `${fmtDay(s.starts_at)}<br>${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)}`;

export async function POST(req: Request) {
  await requireManager();
  const form = await req.formData();
  const siteId = String(form.get("site") ?? "");
  const { from, to, problem } = reportPeriod(form.get("from"), form.get("to"));
  if (!/^[0-9a-f-]{36}$/i.test(siteId)) return respond("Choose a site, then try again.", 400);
  if (problem) return respond(problem, 400);

  const supabase = await createClient();
  const report = await loadSiteReport(supabase, siteId, from, to);
  if (!report) return respond("That site wasn't found.", 404);
  const chosen = new Set(form.getAll("incident").map(String));
  const incidents = report.incidents.filter((i) => chosen.has(i.id));
  // Nothing leaves the system without a record of it
  const { error } = await supabase.rpc("log_site_report", { p_site: siteId, p_from: from, p_to: to, p_incidents: incidents.map((i) => i.ref) });
  if (error) return respond("The report couldn't be recorded in the audit log, so it wasn't produced. Please try again.", 500);

  const t = report.totals;
  const figures: [string, string | number][] = [
    ["Shifts", t.shifts], ["Hours worked", t.hours], ["Late arrivals", t.late], ["No clock-in recorded", t.noClockIn], ["Unfilled places", t.unfilled],
    ...(report.patrols.length ? [["Checkpoints reached", `${t.reached} of ${t.reached + t.missed}`] as [string, string]] : []),
    ["Incidents in this report", incidents.length],
  ];
  const attendance = report.attendance.flatMap((s) => [
    ...s.officers.map((o) => [
      when(s), `${esc(o.name)}<br><small>${esc(s.role)}</small>`, o.clockIn ? fmtTime(o.clockIn) : "–", o.clockOut ? fmtTime(o.clockOut) : "–", o.hours?.toFixed(2) ?? "–",
      [o.late && `${o.late} min late`, o.noClockIn && "No clock-in recorded", o.noClockOut && "No clock-out recorded", !o.noClockIn && !o.noClockOut && !o.clockOut && "Shift in progress"].filter(Boolean).join("<br>") || (o.clockIn ? "On time" : ""),
    ]),
    ...(s.unfilled ? [[when(s), `${s.unfilled} ${s.unfilled === 1 ? "place" : "places"} not filled<br><small>${esc(s.role)}</small>`, "–", "–", "–", "Not filled"]] : []),
  ]);
  const incidentHtml = incidents.map((i) => {
    const text = String(form.get(`text_${i.id}`) ?? "").trim().slice(0, 4000);
    return `<article><h3>${esc(i.kind)}</h3><p><small>Report ${i.ref} · ${fmtDay(i.occurred_at)} at ${fmtTime(i.occurred_at)}${i.location ? ` · ${esc(i.location)}` : ""}</small></p>
${text ? `<p class="words">${esc(text)}</p>` : ""}${i.services.length ? `<p>${esc(i.services.join(", "))} called${i.services_ref ? `. Reference: ${esc(i.services_ref)}` : ""}</p>` : ""}</article>`;
  }).join("\n");

  return respond(printPage({
    title: `Site report: ${report.site}`,
    subtitle: `${report.client ? `${report.client} · ` : ""}${uk(from)} to ${uk(to)} · Prepared by Elite Support Services on ${new Date().toLocaleDateString("en-GB", { timeZone: "Europe/London" })} · Confidential`,
    date: `${from} to ${to}`,
    css: `section { margin-bottom: 24px; } h2 { break-after: avoid; } h3 { font-size: 14px; margin: 0; } p { margin: 4px 0; } small { color: #475569; }
  dl { display: flex; flex-wrap: wrap; gap: 12px 28px; margin: 0 0 24px; padding: 12px 0; border: solid #cbd5e1; border-width: 1px 0; }
  dt { font-size: 12px; color: #475569; } dd { margin: 0; font-size: 18px; font-weight: 600; }
  .wide { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; vertical-align: top; padding: 6px 10px 6px 0; border-bottom: 1px solid #e2e8f0; overflow-wrap: anywhere; } tr { break-inside: avoid; }
  article { border-bottom: 1px solid #e2e8f0; padding: 10px 0; break-inside: avoid; } .words { white-space: pre-wrap; overflow-wrap: anywhere; }`,
    body: `<dl>${figures.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
<section><h2>Attendance</h2>${attendance.length ? `<div class="wide">${table(["Shift", "Officer", "In", "Out", "Hours", "Notes"], attendance)}</div><p><small>Hours are after breaks.</small></p>` : "<p>No shifts between these dates.</p>"}</section>
${report.patrols.length ? `<section><h2>Patrols</h2><div class="wide">${table(["Shift", "Scanned", "Ticked by hand", "Missed", "Checkpoints missed"],
      report.patrols.map((p) => [when(p), String(p.scanned), String(p.byHand), String(p.missedCount), esc(p.missed.join(", ")) || "None"]))}</div><p><small>Officers scan a code at each checkpoint on every round. Ticked by hand means the officer recorded the visit without scanning the code.</small></p></section>` : ""}
<section><h2>Incidents</h2>${incidentHtml || (report.incidents.length ? "<p>None included in this report.</p>" : "<p>None reported.</p>")}</section>`,
  }), 200, "html");
}
