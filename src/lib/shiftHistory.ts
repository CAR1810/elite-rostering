import { removalText } from "@/lib/removal";
import { RELEASE_LABEL } from "@/lib/replies";
import { fmtDay, fmtTime } from "@/lib/time";

export type ShiftHistoryRow = {
  id: number; at: string; actor_id: string | null; actor_name: string | null; table_name: string;
  staff_id: string | null; staff_name: string | null; action: string; changes: Record<string, unknown> | null;
};

const SHIFT_FIELDS: Record<string, string> = {
  site_id: "Site", position_id: "Role", starts_at: "Start", ends_at: "End", officers_needed: "Staff needed", hourly_rate: "Pay rate",
  notes: "Notes", event_name: "Event name", job_type: "Job type", uniform: "Uniform", check_call_mins: "Check calls", patrol_every_mins: "Patrols",
};
const when = (v: unknown) => `${fmtDay(String(v))} ${fmtTime(String(v))}`;

function value(field: string, v: unknown, nameOf: (id: string) => string | undefined) {
  if (field.endsWith("_mins")) return v ? `every ${v} minutes` : "off";
  if (v === null || v === undefined || v === "") return "not set";
  if (field === "starts_at" || field === "ends_at") return when(v);
  if (field === "site_id" || field === "position_id") return nameOf(String(v)) ?? "unknown";
  if (field.endsWith("_rate")) return `£${Number(v).toFixed(2)}`;
  return String(v);
}

/** What one audit log entry did to a job, in plain words. Empty when it's only the system keeping itself up to date. */
export function describeChange(row: ShiftHistoryRow, nameOf: (id: string) => string | undefined): string[] {
  const c = row.changes ?? {};
  const who = row.staff_name ?? "a former staff member";
  const self = row.actor_id !== null && row.actor_id === row.staff_id;
  // An update holds [before, after] for each field that changed; a new row holds just its values
  const update = row.action === "update";
  const has = (k: string) => k in c;
  const was = (k: string) => (update ? (c[k] as unknown[] | undefined)?.[0] : undefined);
  const now = (k: string) => (update ? (c[k] as unknown[] | undefined)?.[1] : c[k]);
  const out: string[] = [];

  if (row.table_name === "shifts") {
    if (row.action === "insert") return ["Posted the job"];
    if (row.action === "delete") return ["Deleted the job"];
    if (now("status") === "cancelled") out.push("Cancelled the job");
    for (const [k, label] of Object.entries(SHIFT_FIELDS)) {
      if (has(k)) out.push(`${label}: ${value(k, was(k), nameOf)} → ${value(k, now(k), nameOf)}`);
    }
    return out;
  }

  if (row.table_name === "shift_charges") {
    if (!has("charge_rate") || (!update && now("charge_rate") == null)) return [];
    return [`Charge rate: ${update ? `${value("charge_rate", was("charge_rate"), nameOf)} → ` : ""}${value("charge_rate", now("charge_rate"), nameOf)}`];
  }

  if (row.table_name === "shift_applications") {
    if (row.action === "delete") return [`Deleted ${who}'s booking`];
    const status = now("status");
    const comment = now("override_reason") ? `. Comment: ${now("override_reason")}` : "";
    const release = now("release_reason") ? `: ${RELEASE_LABEL[String(now("release_reason"))] ?? now("release_reason")}` : "";
    const note = now("release_note") ? `. ${now("release_note")}` : "";
    if (status === "confirmed") return [`Booked ${who}${comment}`];
    if (status === "applied") return [`${who} applied`];
    if (status === "declined") {
      if (was("status") !== "confirmed") return [`Didn't choose ${who}`];
      return [`Removed ${who}. ${removalText(now("removal_reason") as string | null, now("removal_note") as string | null) ?? "No reason recorded"}`];
    }
    if (status === "withdrawn") return [was("status") === "confirmed" ? `Released ${who}${release}` : self ? `${who} withdrew their application` : `Took back ${who}'s application`];

    if (has("release_requested_at")) out.push(now("release_requested_at") ? `${who} asked to be released${release}${note}` : `Refused ${who}'s request to be released`);
    if (now("attendance_reply") === "yes") out.push(`${who} confirmed they're attending`);
    else if (now("attendance_reply") === "late") out.push(`${who} said they're running late${now("attendance_late_mins") ? ` (about ${now("attendance_late_mins")} min)` : ""}`);
    else if (now("response") === "accepted") out.push(`${who} accepted`);
    if (now("response") === "declined") out.push(`${who} declined`);
    if (now("response") === "pending") out.push(`Asked ${who} to accept again`);
    if (comment) out.push(`Comment on ${who}: ${now("override_reason")}`);
    return out;
  }

  // attendance
  if (row.action === "delete") return [`Deleted ${who}'s clock times`];
  if (now("clock_in_at")) out.push(`${who} clocked in at ${fmtTime(String(now("clock_in_at")))}`);
  if (now("clock_out_at")) out.push(`${who} clocked out at ${fmtTime(String(now("clock_out_at")))}`);
  if (update ? ["adjusted_in_at", "adjusted_out_at", "break_minutes", "adjust_reason"].some(has) : now("adjust_reason")) {
    const parts = [
      has("adjusted_in_at") && (now("adjusted_in_at") ? `start ${fmtTime(String(now("adjusted_in_at")))}` : update && "start as clocked"),
      has("adjusted_out_at") && (now("adjusted_out_at") ? `finish ${fmtTime(String(now("adjusted_out_at")))}` : update && "finish as clocked"),
      has("break_minutes") && (update || Boolean(now("break_minutes"))) && `break ${now("break_minutes")} min`,
    ].filter(Boolean);
    out.push(`Corrected ${who}'s hours${parts.length ? `: ${parts.join(", ")}` : ""}${now("adjust_reason") ? `. Reason: ${now("adjust_reason")}` : ""}`);
  }
  if (update && has("approved_at")) out.push(now("approved_at") ? `Approved ${who}'s timesheet` : `Took back approval of ${who}'s timesheet`);
  return out;
}
