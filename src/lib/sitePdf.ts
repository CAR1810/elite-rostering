import pdfmake, { type Content, type TableCell } from "pdfmake";
import Roboto from "pdfmake/fonts/Roboto.js";
import type { SiteReport } from "@/lib/siteReport";
import { fmtDay, fmtTime } from "@/lib/time";

// Fonts are put inside the file, so names with accents show correctly on any device
pdfmake.setFonts(Roboto);
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((path) => Object.values(Roboto.Roboto).includes(path));

const GREY = "#475569", LINE = "#cbd5e1";
const uk = (d: string) => d.split("-").reverse().join("/");
const small = (text: string): Content => ({ text, fontSize: 8, color: GREY });
const when = (s: { starts_at: string; ends_at: string }): Content => ({ stack: [fmtDay(s.starts_at), `${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)}`] });
const heading = (text: string): Content => ({ text, fontSize: 13, bold: true, margin: [0, 18, 0, 6], headlineLevel: 1 });
const table = (widths: (number | "*")[], head: string[], rows: TableCell[][]): Content => ({
  table: { headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true, widths, body: [head.map((text) => ({ text, bold: true })), ...rows] },
  layout: { hLineWidth: (i) => (i ? 0.5 : 0), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0, paddingRight: () => 8, paddingTop: () => 4, paddingBottom: () => 4 },
});

/** The report as a PDF file. incidents are the ones the manager chose, each with the wording they wrote. */
export function sitePdf(report: SiteReport, from: string, to: string, incidents: { incident: SiteReport["incidents"][number]; text: string }[]): Promise<Buffer> {
  const t = report.totals, title = `Site report: ${report.site}`;
  const figures: [string, string | number][] = [
    ["Shifts", t.shifts], ["Hours worked", t.hours], ["Late arrivals", t.late], ["No clock-in recorded", t.noClockIn], ["Unfilled places", t.unfilled],
    ...(report.patrols.length ? [["Checkpoints reached", `${t.reached} of ${t.reached + t.missed}`] as [string, string]] : []),
    ["Incidents in this report", incidents.length],
  ];
  const attendance = report.attendance.flatMap((s): TableCell[][] => [
    ...s.officers.map((o): TableCell[] => [
      when(s), { stack: [o.name, small(s.role)] }, o.clockIn ? fmtTime(o.clockIn) : "–", o.clockOut ? fmtTime(o.clockOut) : "–", o.hours?.toFixed(2) ?? "–",
      [o.late && `${o.late} min late`, o.noClockIn && "No clock-in recorded", o.noClockOut && "No clock-out recorded", !o.noClockIn && !o.noClockOut && !o.clockOut && "Shift in progress"].filter(Boolean).join("\n") || (o.clockIn ? "On time" : ""),
    ]),
    ...(s.unfilled ? [[when(s), { stack: [`${s.unfilled} ${s.unfilled === 1 ? "place" : "places"} not filled`, small(s.role)] }, "–", "–", "–", "Not filled"]] : []),
  ]);

  return pdfmake.createPdf({
    pageSize: "A4", pageMargins: [42, 42, 42, 48], defaultStyle: { font: "Roboto", fontSize: 9.5, lineHeight: 1.15, color: "#11151e" },
    info: { title: `${title}, ${uk(from)} to ${uk(to)}`, author: "Elite Support Services" },
    footer: (page, pages) => ({ margin: [42, 14, 42, 0], columns: [small(`${title} · Confidential`), { text: `Page ${page} of ${pages}`, alignment: "right", fontSize: 8, color: GREY }] }),
    // Start a section on the next page if there's no room for its first rows
    pageBreakBefore: (node) => node.headlineLevel === 1 && node.startPosition.verticalRatio > 0.85,
    content: [
      { text: title, fontSize: 18, bold: true },
      { text: [report.client, `${uk(from)} to ${uk(to)}`].filter(Boolean).join(" · "), color: GREY, margin: [0, 3, 0, 0] },
      { text: `Prepared by Elite Support Services on ${new Date().toLocaleDateString("en-GB", { timeZone: "Europe/London" })} · Confidential`, color: GREY, margin: [0, 2, 0, 12] },
      {
        table: { widths: figures.map(() => "*" as const), body: [figures.map(([k]) => small(k)), figures.map(([, v]) => ({ text: String(v), fontSize: 13, bold: true }))] },
        layout: { hLineWidth: (i) => (i === 1 ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0, paddingTop: () => 5, paddingBottom: () => 3 },
      },
      heading("Attendance"),
      ...(attendance.length ? [table([68, "*", 34, 34, 36, 110], ["Shift", "Officer", "In", "Out", "Hours", "Notes"], attendance), { text: "Hours are after breaks.", fontSize: 8, color: GREY, margin: [0, 5, 0, 0] as [number, number, number, number] }] : ["No shifts between these dates."]),
      ...(report.patrols.length ? [
        heading("Patrols"),
        table([68, 45, 70, 38, "*"], ["Shift", "Scanned", "Ticked by hand", "Missed", "Checkpoints missed"],
          report.patrols.map((p) => [when(p), String(p.scanned), String(p.byHand), String(p.missedCount), p.missed.join(", ") || "None"])),
        { text: "Officers scan a code at each checkpoint on every round. Ticked by hand means the officer recorded the visit without scanning the code.", fontSize: 8, color: GREY, margin: [0, 5, 0, 0] as [number, number, number, number] },
      ] : []),
      heading("Incidents"),
      ...(incidents.length ? incidents.map(({ incident: i, text }): Content => ({
        margin: [0, 0, 0, 12],
        stack: [
          { text: i.kind, bold: true, fontSize: 10.5 },
          small([`Report ${i.ref}`, `${fmtDay(i.occurred_at)} at ${fmtTime(i.occurred_at)}`, i.location].filter(Boolean).join(" · ")),
          ...(text ? [{ text, margin: [0, 4, 0, 0] as [number, number, number, number] }] : []),
          ...(i.services.length ? [{ text: `${i.services.join(", ")} called${i.services_ref ? `. Reference: ${i.services_ref}` : ""}`, margin: [0, 4, 0, 0] as [number, number, number, number] }] : []),
        ],
      })) : [report.incidents.length ? "None included in this report." : "None reported."]),
    ],
  }).getBuffer();
}
