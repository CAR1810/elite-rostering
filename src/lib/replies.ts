export const RELEASE_LABEL: Record<string, string> = {
  sickness: "Sickness", holiday: "Holiday", no_longer_available: "No longer available",
};

type App = {
  status: string; response?: string | null; release_reason?: string | null; release_requested_at?: string | null;
  attendance_check_sent_at?: string | null; attendance_reply?: string | null; attendance_late_mins?: number | null;
};

/** How an officer has replied to a booked shift, for managers. */
export function replyOf(a: App): { text: string; cls: string } | null {
  if (a.status === "withdrawn" && a.release_reason) return { text: `Released (${RELEASE_LABEL[a.release_reason]})`, cls: "text-slate-500" };
  if (a.status !== "confirmed") return null;
  if (a.response === "declined") return { text: "Declined", cls: "text-red-700 font-medium" };
  if (a.release_requested_at) return { text: `Asked to be released: ${RELEASE_LABEL[a.release_reason ?? ""] ?? ""}`, cls: "text-amber-700 font-medium" };
  if (a.attendance_reply === "late") return { text: `Running late (about ${a.attendance_late_mins} min)`, cls: "text-amber-700 font-medium" };
  if (a.attendance_reply === "yes") return { text: "Confirmed attending ✓", cls: "text-green-700 font-medium" };
  if (a.attendance_check_sent_at) return { text: "No reply to 2-hour check", cls: "text-amber-700" };
  if (a.response === "pending") return { text: "Awaiting reply", cls: "text-blue-700" };
  return { text: "Accepted", cls: "text-green-700" };
}

/** Booked and still coming: hasn't declined or asked to be released. */
export const isStaying = (a: { status: string; response?: string | null; release_requested_at?: string | null }) =>
  a.status === "confirmed" && a.response !== "declined" && !a.release_requested_at;
