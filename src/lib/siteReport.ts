import type { SupabaseClient } from "@supabase/supabase-js";
import { LATE_MINUTES } from "@/lib/insights";
import { CHECKPOINT_COLS, patrolRounds, patrolTotals, type Checkpoint, type Visit } from "@/lib/patrol";
import { addDays, londonDate, londonToUtc } from "@/lib/time";
import { worked } from "@/lib/timesheets";

export const MAX_DAYS = 93;

export type SiteIncident = {
  id: string; ref: number; kind: string; occurred_at: string; location: string | null; description: string;
  action_taken: string | null; services: string[]; services_ref: string | null; reviewed_at: string | null;
};
export type SiteShift = {
  id: string; starts_at: string; ends_at: string; status: string; officers_needed: number; patrol_every_mins: number | null;
  positions: { name: string } | null;
  shift_applications: { profile_id: string; status: string; response: string; profiles: { first_name: string; last_name: string } | null }[];
  attendance: ({ profile_id: string } & NonNullable<Parameters<typeof worked>[0]>)[];
  checkpoint_visits: Visit[];
  incidents: SiteIncident[];
};

// Only what the report needs. The people named in an incident, its photos, office notes, pay and
// charge rates are never asked for, so they can't end up in something sent to a client.
const SELECT = `id, starts_at, ends_at, status, officers_needed, patrol_every_mins, positions(name),
  shift_applications(profile_id, status, response, profiles!shift_applications_profile_id_fkey(first_name, last_name)),
  attendance(profile_id, clock_in_at, clock_out_at, adjusted_in_at, adjusted_out_at, break_minutes),
  checkpoint_visits(id, checkpoint_id, at, scanned, away),
  incidents(id, ref, kind, occurred_at, location, description, action_taken, services, services_ref, reviewed_at)`;

/** Site and dates from the address or a form. Dates default to last month. */
export function reportPeriod(from: unknown, to: unknown) {
  const date = (d: unknown) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) ? d : null);
  const lastMonthEnd = addDays(`${londonDate(new Date()).slice(0, 7)}-01`, -1);
  const f = date(from) ?? `${lastMonthEnd.slice(0, 7)}-01`, t = date(to) ?? lastMonthEnd;
  const problem = t < f ? "The end date is before the start date." : t > addDays(f, MAX_DAYS - 1) ? `Choose ${MAX_DAYS} days or fewer.` : null;
  return { from: f, to: t, problem };
}

export type SiteReport = NonNullable<Awaited<ReturnType<typeof loadSiteReport>>>;

/** Everything a client is told about one site: shifts that started between two dates, up to now. */
export async function loadSiteReport(supabase: SupabaseClient, siteId: string, from: string, to: string) {
  const now = Date.now();
  const end = Math.min(londonToUtc(addDays(to, 1), "00:00").getTime(), now);
  const { data: site, error } = await supabase.from("sites").select(`id, name, clients(name), site_checkpoints(${CHECKPOINT_COLS})`).eq("id", siteId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!site) return null;
  const shifts: SiteShift[] = [];
  // The database returns at most 1,000 rows at a time
  for (let page = 0; ; page++) {
    const { data, error } = await supabase.from("shifts").select(SELECT).eq("site_id", siteId)
      .gte("starts_at", londonToUtc(from, "00:00").toISOString()).lt("starts_at", new Date(end).toISOString())
      .order("starts_at").order("id").range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    shifts.push(...(data as unknown as SiteShift[]));
    if (data.length < 1000) break;
  }
  return {
    site: site.name as string, client: (site.clients as unknown as { name: string } | null)?.name ?? "",
    ...summariseSite(shifts, site.site_checkpoints as Checkpoint[], now),
  };
}

export function summariseSite(all: SiteShift[], checkpoints: Checkpoint[], now: number) {
  const shifts = all.filter((s) => s.status !== "cancelled");
  const attendance = shifts.map((s) => {
    const start = Date.parse(s.starts_at), due = start + LATE_MINUTES * 60000;
    const officers = s.shift_applications.filter((a) => a.status === "confirmed" && a.response !== "declined").map((a) => {
      const { clockIn, clockOut, hours } = worked(s.attendance.find((t) => t.profile_id === a.profile_id));
      const late = clockIn && Date.parse(clockIn) > due ? Math.floor((Date.parse(clockIn) - start) / 60000) : 0;
      return {
        name: `${a.profiles?.first_name ?? ""} ${a.profiles?.last_name ?? ""}`.trim(), clockIn, clockOut, hours, late,
        noClockIn: !clockIn && now > due, noClockOut: Boolean(clockIn && !clockOut && now > Date.parse(s.ends_at)),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { id: s.id, starts_at: s.starts_at, ends_at: s.ends_at, role: s.positions?.name ?? "", officers, unfilled: Math.max(0, s.officers_needed - officers.length) };
  });

  const patrols = shifts.map((s) => {
    const rounds = patrolRounds(s, checkpoints, s.checkpoint_visits, now);
    const stops = rounds.flatMap((r) => r.stops);
    const missed = new Map<string, number>();
    for (const x of stops) if (x.state === "missed") missed.set(x.checkpoint.name, (missed.get(x.checkpoint.name) ?? 0) + 1);
    const byHand = stops.filter((x) => x.visit && !x.visit.scanned).length;
    const { done, missed: missedCount } = patrolTotals(rounds);
    return {
      id: s.id, starts_at: s.starts_at, ends_at: s.ends_at, scanned: done - byHand, byHand, missedCount,
      missed: [...missed].map(([name, n]) => (n > 1 ? `${name} (${n} times)` : name)),
      away: stops.filter((x) => x.visit?.away).length,
    };
  }).filter((p) => p.scanned + p.byHand + p.missedCount > 0);

  const officers = attendance.flatMap((s) => s.officers);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  return {
    attendance, patrols,
    // Including any on a shift that was cancelled afterwards
    incidents: all.flatMap((s) => s.incidents).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)),
    totals: {
      shifts: shifts.length, hours: Math.round(sum(officers.map((o) => o.hours ?? 0)) * 100) / 100,
      clockedIn: officers.filter((o) => o.clockIn).length, late: officers.filter((o) => o.late).length,
      noClockIn: officers.filter((o) => o.noClockIn).length, noClockOut: officers.filter((o) => o.noClockOut).length,
      unfilled: sum(attendance.map((s) => s.unfilled)),
      reached: sum(patrols.map((p) => p.scanned + p.byHand)), missed: sum(patrols.map((p) => p.missedCount)), away: sum(patrols.map((p) => p.away)),
    },
  };
}
