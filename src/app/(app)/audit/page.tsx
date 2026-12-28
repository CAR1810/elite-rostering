import Link from "next/link";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fieldLabel } from "@/lib/staffReport";
import { fmtDay, fmtTime } from "@/lib/time";

const TABLE_LABEL: Record<string, string> = {
  profiles: "Staff record", bank_details: "Bank details", sia_licences: "SIA licence", vetting_files: "BS 7858 file",
  staff_certificates: "Certificate", shifts: "Shift", shift_applications: "Booking", attendance: "Clock in/out or timesheet",
  clients: "Client", sites: "Site", site_rates: "Site rates", staff_identity: "NI, passport and next of kin", staff_reports: "Staff information report", site_reports: "Site report for a client", shift_charges: "Shift charge rate", site_checkpoints: "Patrol checkpoint", incidents: "Incident review", panic_alerts: "Panic alert",
  holiday_requests: "Holiday request", holiday_terms: "Holiday type", holiday_adjustments: "Holiday hours added or taken off", holiday_settings: "Holiday settings",
};
const ACTION_LABEL: Record<string, string> = { insert: "Added", update: "Changed", delete: "Deleted", export: "Ran" };

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "empty";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

function linkFor(table: string, rowId: string | null) {
  if (!rowId) return null;
  const [a] = rowId.split(":");
  if (table === "profiles" || table === "staff_identity") return `/staff/${a}`;
  if (["shifts", "shift_applications", "attendance", "shift_charges"].includes(table)) return `/shifts/${a}`;
  if (table === "holiday_terms") return `/holidays/${a}`;
  if (table === "panic_alerts") return "/panic?show=all";
  if (table === "incidents") return `/incidents/${a}`;
  return null;
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ table?: string; page?: string }> }) {
  const me = await getMe();
  if (me.role !== "admin") redirect("/dashboard");
  const { table = "", page = "1" } = await searchParams;
  const pageNo = Math.max(1, Number(page) || 1), size = 100;
  const supabase = await createClient();
  let q = supabase.from("audit_log").select("id, actor_id, table_name, row_id, action, changes, at")
    .order("at", { ascending: false }).range((pageNo - 1) * size, pageNo * size - 1);
  if (table) q = q.eq("table_name", table);
  const { data: rows } = await q;
  const ids = [...new Set((rows ?? []).flatMap((r) => [r.actor_id, ...(r.table_name === "staff_reports" ? r.changes?.staff ?? [] : [])]).filter(Boolean))] as string[];
  const people: { id: string; first_name: string; last_name: string }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    people.push(...((await supabase.from("profiles").select("id, first_name, last_name").in("id", ids.slice(i, i + 100))).data ?? []));
  }
  const nameOf = new Map(people.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <p className="text-sm text-slate-600">Every change to staff records, vetting, licences, shifts, bookings, timesheets, clients, sites and rates. Admins only. Bank, NI, passport and next of kin details are recorded as changed, without the details themselves. Reports for clients show who they were for and what they included.</p>
      <form className="flex gap-2 items-end">
        <div>
          <label className="label">Show</label>
          <select name="table" defaultValue={table} className="input">
            <option value="">Everything</option>
            {Object.entries(TABLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <button className="btn-secondary">Filter</button>
      </form>
      <div className="card p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left"><tr><th className="p-2">When</th><th className="p-2">Who</th><th className="p-2">What</th><th className="p-2">Details</th></tr></thead>
          <tbody>
            {(rows ?? []).map((r) => {
              const href = linkFor(r.table_name, r.row_id);
              const changes = (r.changes ?? {}) as Record<string, unknown>;
              return (
                <tr key={r.id} className="border-t align-top">
                  <td className="p-2 whitespace-nowrap">{fmtDay(r.at)} {fmtTime(r.at)}</td>
                  <td className="p-2">{r.actor_id ? nameOf.get(r.actor_id) ?? "Unknown" : "System"}</td>
                  <td className="p-2">{ACTION_LABEL[r.action] ?? r.action} {(TABLE_LABEL[r.table_name] ?? r.table_name).toLowerCase()}{href && <> · <Link className="underline" href={href}>open</Link></>}</td>
                  <td className="p-2 text-slate-600">
                    {r.table_name === "site_reports"
                      ? <>
                          <div><b>Site</b>: {show(changes.site)} ({show(changes.client)})</div>
                          <div><b>Dates</b>: {show(changes.from)} to {show(changes.to)}</div>
                          <div><b>Incident reports included</b>: {((changes.incidents ?? []) as number[]).join(", ") || "none"}</div>
                        </>
                      : r.action === "export"
                      ? <>
                          <div><b>For</b>: {show(changes.client)} ({changes.format === "print" ? "print or PDF" : "Excel"})</div>
                          <div><b>Staff</b>: {((changes.staff ?? []) as string[]).map((s) => nameOf.get(s) ?? "Removed staff member").join(", ")}</div>
                          <div><b>Details</b>: {((changes.fields ?? []) as string[]).map(fieldLabel).join(", ")}</div>
                        </>
                      : r.action === "update"
                      ? Object.entries(changes).map(([k, v]) => (
                          <div key={k}><b>{k.replace(/_/g, " ")}</b>: {Array.isArray(v) ? `${show(v[0])} → ${show(v[1])}` : show(v)}</div>
                        ))
                      : <span>{Object.keys(changes).length} fields</span>}
                  </td>
                </tr>
              );
            })}
            {!rows?.length && <tr><td colSpan={4} className="p-3 text-slate-500">Nothing recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex gap-4 text-sm">
        {pageNo > 1 && <Link className="underline" href={`/audit?${new URLSearchParams({ table, page: String(pageNo - 1) })}`}>Newer</Link>}
        {(rows?.length ?? 0) === size && <Link className="underline" href={`/audit?${new URLSearchParams({ table, page: String(pageNo + 1) })}`}>Older</Link>}
      </div>
    </div>
  );
}
