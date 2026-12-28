import { addDays, fmtDay } from "@/lib/time";

export type Balance = {
  profile_id: string; basis: "irregular" | "fixed" | "none"; year_start: string; year_end: string; hours_worked: number;
  entitlement: number; building: number; adjusted: number; used: number; requested: number; remaining: number; avg_week: number | null;
};

export type HolidayRequest = {
  id: string; profile_id: string; from_date: string; to_date: string; hours: number | null; note: string | null;
  status: "requested" | "approved" | "refused" | "cancelled"; decision_reason: string | null; created_at: string;
};
export const REQUEST_COLS = "id, profile_id, from_date, to_date, hours, note, status, decision_reason, created_at";

export const BASIS_LABEL = { irregular: "Hours vary (12.07%)", fixed: "Fixed hours", none: "No paid holiday" };
export const STATUS = {
  requested: { label: "Waiting", pill: "pill-amber" }, approved: { label: "Approved", pill: "pill-green" },
  refused: { label: "Refused", pill: "pill-red" }, cancelled: { label: "Cancelled", pill: "" },
};

export const hrs = (n: number) => `${Math.round(n * 100) / 100} ${Math.abs(n) === 1 ? "hour" : "hours"}`;
export const ukDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const dayCount = (r: { from_date: string; to_date: string }) => Math.round((Date.parse(r.to_date) - Date.parse(r.from_date)) / 864e5) + 1;
export const datesOf = (r: { from_date: string; to_date: string }) => {
  const day = (d: string) => fmtDay(`${d}T12:00:00Z`);
  return r.from_date === r.to_date ? day(r.from_date) : `${day(r.from_date)} to ${day(r.to_date)}`;
};

/** Notice rules unless the contract says otherwise (gov.uk/holiday-entitlement-rights/booking-time-off):
 *  staff give twice the length of the leave plus a day; to refuse, the employer gives the length of the leave plus a day. */
export function notice(r: { from_date: string; to_date: string }, askedOn: string) {
  const days = dayCount(r);
  return { short: addDays(r.from_date, -(2 * days + 1)) < askedOn, refuseBy: addDays(r.from_date, -(days + 1)) };
}

/** Hours to suggest when approving: what they asked for, or their average working week for that many days. */
export const suggestHours = (r: HolidayRequest, b?: Balance) =>
  b?.basis === "none" ? 0 : r.hours ?? (b?.avg_week ? Math.round((b.avg_week * dayCount(r)) / 7) : null);
