import ExcelJS from "exceljs";
import { requireManager } from "@/lib/auth";
import { esc, printPage } from "@/lib/printPage";
import { createClient } from "@/lib/supabase/server";
import { loadReportPeople, REPORT_FIELDS, type ReportPerson } from "@/lib/staffReport";

const NO_STORE = { "Cache-Control": "no-store" };
const problem = (message: string, status: number) => new Response(message, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });

export async function POST(req: Request) {
  await requireManager();
  const form = await req.formData();
  const recipient = (form.get("for") ?? "").toString().trim().slice(0, 200);
  const event = (form.get("event") ?? "").toString().trim().slice(0, 200);
  const client = recipient && event ? `${recipient} - ${event}` : recipient;
  const chosen = new Set(form.getAll("fields").map(String));
  const fields = REPORT_FIELDS.filter((f) => chosen.has(f.key));
  const ids = [...new Set(form.getAll("ids").map(String))].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const format = form.get("format") === "print" ? "print" : "xlsx";
  if (!client) return problem("Say who the report is for, then try again.", 400);
  if (!fields.length || !ids.length) return problem("Choose at least one person and one detail, then try again.", 400);

  const supabase = await createClient();
  const people = await loadReportPeople(supabase, ids);
  if (!people.length) return problem("None of those staff were found.", 404);
  // Nothing leaves the system without a record of it
  const { error } = await supabase.rpc("log_staff_report", {
    p_client: client, p_fields: fields.map((f) => f.key), p_staff: people.map((p) => p.id), p_format: format,
  });
  if (error) return problem("The report couldn't be recorded in the audit log, so it wasn't produced. Please try again.", 500);

  const date = new Date().toLocaleDateString("en-GB", { timeZone: "Europe/London" });
  if (format === "print") {
    return new Response(staffPage(client, date, fields, people), { headers: { ...NO_STORE, "Content-Type": "text/html; charset=utf-8" } });
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Staff information", { views: [{ state: "frozen", ySplit: 1 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToHeight: 0 } });
  ws.columns = fields.map((f) => ({
    header: f.label, key: f.key,
    width: Math.min(45, Math.max(f.label.length, ...people.map((p) => p.values[f.key].length)) + 2),
    style: { numFmt: "@", alignment: { vertical: "top", wrapText: true } },
  }));
  people.forEach((p) => ws.addRow(p.values));
  ws.getRow(1).font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  const file = `Elite Support Services - Staff information - ${client} - ${date.split("/").reverse().join("-")}.xlsx`;
  return new Response(buf as ArrayBuffer, {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file.replace(/[^\w .()-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file)}`,
    },
  });
}

function staffPage(client: string, date: string, fields: { key: string; label: string }[], people: ReportPerson[]) {
  return printPage({
    title: `Staff information for ${client}`,
    subtitle: `Elite Support Services · ${date} · ${people.length} ${people.length === 1 ? "person" : "people"} · Confidential`,
    date,
    css: `section { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin-bottom: 14px; break-inside: avoid; }
  dl { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin: 0; }
  dt { font-size: 12px; color: #475569; } dd { margin: 0; overflow-wrap: anywhere; }
  @media (max-width: 480px) { dl { grid-template-columns: 1fr; } }`,
    body: people.map((p) => `<section><h2>${esc(p.name)}</h2><dl>${fields.filter((f) => f.key !== "full_name")
      .map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(p.values[f.key]) || "Not on file"}</dd></div>`).join("")}</dl></section>`).join("\n"),
  });
}
