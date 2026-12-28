import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, hoursBetween, londonDate, londonToUtc, weekStart } from "@/lib/time";
import { worked } from "@/lib/timesheets";

export const WEEKS = 8;
/** Same grace period as the late clock-in alert to managers. */
export const LATE_MINUTES = 10;

export type Money = { charge: number; pay: number; hours: number };
const none = (): Money => ({ charge: 0, pay: 0, hours: 0 });
const add = (a: Money, b: Money) => { a.charge += b.charge; a.pay += b.pay; a.hours += b.hours; };

export type InsightShift = {
  id: string; starts_at: string; ends_at: string; officers_needed: number; hourly_rate: number | null;
  sites: { clients: { name: string } | null } | null;
  shift_charges: { charge_rate: number | null } | null;
  shift_applications: { profile_id: string; status: string; response: string }[];
  attendance: ({ profile_id: string } & NonNullable<Parameters<typeof worked>[0]>)[];
};

/** Shifts from the first charted week to the end of the cover chart. */
export async function loadInsightShifts(supabase: SupabaseClient, now = new Date()) {
  const today = londonDate(now);
  const monday = weekStart(today);
  const from = londonToUtc(addDays(monday, -7 * (WEEKS - 1)), "00:00").toISOString();
  const to = londonToUtc(addDays(today, 7), "00:00").toISOString();
  const all: InsightShift[] = [];
  // The database returns at most 1,000 rows at a time
  for (let page = 0; ; page++) {
    const { data, error } = await supabase.from("shifts")
      .select("id, starts_at, ends_at, officers_needed, hourly_rate, sites(clients(name)), shift_charges(charge_rate), shift_applications(profile_id, status, response), attendance(profile_id, clock_in_at, clock_out_at, adjusted_in_at, adjusted_out_at, break_minutes)")
      .neq("status", "cancelled").gte("starts_at", from).lt("starts_at", to)
      .order("starts_at").order("id").range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    all.push(...(data as unknown as InsightShift[]));
    if (data.length < 1000) return all;
  }
}

/** Money uses the same basis as the Financials forecast: worked hours where known, otherwise rostered hours. */
export function summarise(shifts: InsightShift[], now = new Date()) {
  const today = londonDate(now);
  const monday = weekStart(today);
  const weeks = Array.from({ length: WEEKS }, (_, i) => ({ start: addDays(monday, 7 * (i - WEEKS + 1)), ...none() }));
  const cover = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, i), needed: 0, filled: 0 }));
  const clients = new Map<string, Money>();
  const clock = { onTime: 0, late: 0, missing: 0 };
  let missingRates = 0;

  for (const s of shifts) {
    const date = londonDate(s.starts_at);
    const booked = s.shift_applications.filter((a) => a.status === "confirmed" && a.response !== "declined");
    const day = cover.find((c) => c.date === date);
    if (day) { day.needed += s.officers_needed; day.filled += Math.min(booked.length, s.officers_needed); }

    const week = weeks.find((w) => w.start === weekStart(date));
    if (!week) continue;
    const chargeRate = s.shift_charges?.charge_rate ?? null;
    const due = Date.parse(s.starts_at) + LATE_MINUTES * 60000;
    for (const a of booked) {
      const w = worked(s.attendance.find((t) => t.profile_id === a.profile_id));
      const hours = w.hours ?? hoursBetween(s.starts_at, s.ends_at);
      if (chargeRate === null || s.hourly_rate === null) missingRates++;
      const m = { hours, charge: hours * Number(chargeRate ?? 0), pay: hours * Number(s.hourly_rate ?? 0) };
      add(week, m);
      const client = s.sites?.clients?.name || "No client";
      const c = clients.get(client) ?? none();
      add(c, m);
      clients.set(client, c);
      if (due < now.getTime()) clock[!w.clockIn ? "missing" : Date.parse(w.clockIn) <= due ? "onTime" : "late"]++;
    }
  }

  const ranked = [...clients].map(([name, m]) => ({ name, ...m })).sort((a, b) => b.charge - a.charge);
  const top = ranked.slice(0, ranked.length > 6 ? 5 : 6);
  if (ranked.length > 6) {
    const other = none();
    ranked.slice(5).forEach((c) => add(other, c));
    top.push({ name: `${ranked.length - 5} other clients`, ...other });
  }
  return { weeks, cover, clients: top, clock, missingRates };
}
