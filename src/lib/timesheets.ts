import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, londonDate, londonToUtc } from "@/lib/time";

export type TimesheetRow = {
  shiftId: string;
  profileId: string;
  firstName: string;
  lastName: string;
  client: string;
  site: string;
  location: string;
  position: string;
  rosteredStart: string;
  rosteredEnd: string;
  clockIn: string | null;      // after any manager correction
  clockOut: string | null;
  originalIn: string | null;   // what the officer actually tapped
  originalOut: string | null;
  adjusted: boolean;
  /** Clock time came from the phone after it had no signal */
  sentLate: boolean;
  adjustReason: string | null;
  breakMinutes: number;
  hours: number | null;        // worked hours minus breaks, 2 dp; null until clocked in and out
  rate: number | null;
  approved: boolean;
  bank?: { account_number: string | null; sort_code: string | null; account_name: string | null };
};

/** Default period: this calendar month so far (UK time). */
export function defaultPeriod() {
  const today = londonDate(new Date());
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

type Clocked = { clock_in_at: string | null; clock_out_at: string | null; adjusted_in_at: string | null; adjusted_out_at: string | null; break_minutes: number | null };

/** Clock times after any manager correction, and the hours worked minus breaks. */
export function worked(t?: Clocked) {
  const clockIn = t?.adjusted_in_at ?? t?.clock_in_at ?? null;
  const clockOut = t?.adjusted_out_at ?? t?.clock_out_at ?? null;
  const breakMinutes = t?.break_minutes ?? 0;
  const hours = clockIn && clockOut
    ? Math.max(0, Math.round(((Date.parse(clockOut) - Date.parse(clockIn)) / 6e4 - breakMinutes) / 60 * 100) / 100)
    : null;
  return { clockIn, clockOut, breakMinutes, hours };
}

/** Every booked (not declined) shift starting between from and to inclusive, with attendance. */
export async function loadTimesheet(supabase: SupabaseClient, from: string, to: string, withBank = false) {
  const start = londonToUtc(from, "00:00").toISOString();
  const end = londonToUtc(addDays(to, 1), "00:00").toISOString();
  const { data: apps, error } = await supabase.from("shift_applications")
    .select("shift_id, profile_id, profiles!shift_applications_profile_id_fkey(first_name, last_name), shifts!inner(starts_at, ends_at, status, hourly_rate, positions(name), sites(name, address, postcode, clients(name)))")
    .eq("status", "confirmed").neq("response", "declined")
    .neq("shifts.status", "cancelled").gte("shifts.starts_at", start).lt("shifts.starts_at", end);
  if (error) throw new Error(error.message);
  const shiftIds = [...new Set((apps ?? []).map((a) => a.shift_id))];
  const { data: att } = shiftIds.length
    ? await supabase.from("attendance").select("*").in("shift_id", shiftIds)
    : { data: [] };
  const attOf = new Map((att ?? []).map((a) => [`${a.shift_id}:${a.profile_id}`, a]));

  let bank = new Map<string, TimesheetRow["bank"]>();
  if (withBank) {
    const ids = [...new Set((apps ?? []).map((a) => a.profile_id))];
    const { data: b } = ids.length
      ? await supabase.from("bank_details").select("profile_id, account_number, sort_code, account_name").in("profile_id", ids)
      : { data: [] };
    bank = new Map((b ?? []).map((r) => [r.profile_id, r]));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: TimesheetRow[] = (apps ?? []).map((a: any) => {
    const s = a.shifts;
    const t = attOf.get(`${a.shift_id}:${a.profile_id}`);
    const { clockIn, clockOut, breakMinutes, hours } = worked(t);
    return {
      shiftId: a.shift_id, profileId: a.profile_id,
      firstName: a.profiles?.first_name ?? "", lastName: a.profiles?.last_name ?? "",
      client: s.sites?.clients?.name ?? "", site: s.sites?.name ?? "",
      location: [s.sites?.address, s.sites?.postcode].filter(Boolean).join(", "),
      position: s.positions?.name ?? "",
      rosteredStart: s.starts_at, rosteredEnd: s.ends_at,
      clockIn, clockOut, originalIn: t?.clock_in_at ?? null, originalOut: t?.clock_out_at ?? null,
      adjusted: Boolean(t?.adjusted_in_at || t?.adjusted_out_at || breakMinutes),
      sentLate: Boolean(t?.clock_in_sent_late || t?.clock_out_sent_late),
      adjustReason: t?.adjust_reason ?? null,
      breakMinutes, hours,
      rate: s.hourly_rate != null ? Number(s.hourly_rate) : null,
      approved: Boolean(t?.approved_at),
      bank: bank.get(a.profile_id),
    };
  });
  rows.sort((x, y) => x.rosteredStart.localeCompare(y.rosteredStart) || x.lastName.localeCompare(y.lastName));
  return rows;
}
