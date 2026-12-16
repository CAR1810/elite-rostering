import ExcelJS from "exceljs";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { defaultPeriod, loadTimesheet } from "@/lib/timesheets";

const TZ = "Europe/London";
const ukDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { timeZone: TZ });
const hhmm = (d: string | null) => (d ? new Date(d).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "");

// Same 15 columns, in the same order, as Ubeya's "Detailed payroll report".
const HEADERS = ["Client name", "First Name", "Last Name", "Date", "Shift time", "Position", "Event name", "Clock in", "Clock out",
  "Location", "Total time", "Hourly rate", "Bank Account Number", "Sort Code (Numbers Only)", "Name On Bank Account "];

export async function GET(req: Request) {
  await requireManager();
  const url = new URL(req.url);
  const def = defaultPeriod();
  const from = url.searchParams.get("from") || def.from;
  const to = url.searchParams.get("to") || def.to;
  const approvedOnly = url.searchParams.get("approved") !== "0";
  const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";

  const supabase = await createClient();
  const rows = (await loadTimesheet(supabase, from, to, true))
    .filter((r) => (approvedOnly ? r.approved : Date.parse(r.rosteredStart) <= Date.now()));

  const data = rows.map((r) => [
    r.client, r.firstName, r.lastName, ukDate(r.rosteredStart),
    `${hhmm(r.rosteredStart)} - ${hhmm(r.rosteredEnd)}`, r.position, r.site,
    hhmm(r.clockIn), hhmm(r.clockOut), r.location, r.hours ?? "", r.rate ?? "",
    r.bank?.account_number ?? "", r.bank?.sort_code ?? "", r.bank?.account_name ?? "",
  ]);
  const name = `Elite Support Services - Detailed payroll report - ${from} - ${to}`;

  if (format === "csv") {
    const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = [HEADERS, ...data].map((r) => r.map(esc).join(",")).join("\r\n");
    return new Response("﻿" + csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` },
    });
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Elite Support Services - Detail");
  ws.addRow(HEADERS).font = { bold: true };
  data.forEach((r) => ws.addRow(r));
  if (data.length) ws.addRow(["", "", "", "", "", "", "", "", "", "", { formula: `SUM(K2:K${data.length + 1})` }]);
  ws.columns.forEach((c, i) => { c.width = [22, 14, 16, 12, 15, 18, 30, 9, 9, 40, 10, 11, 18, 22, 22][i]; });
  ws.getColumn(13).numFmt = "@";
  ws.getColumn(14).numFmt = "@";
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
    },
  });
}
