"use server";

import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readSheet, toIsoDate } from "@/lib/sheet";
import { londonDate } from "@/lib/time";
import { loadTimesheet } from "@/lib/timesheets";

export type Line = { name: string; date: string; site: string; ubeya: number | null; ours: number | null; approved?: boolean };
export type CompareResult = {
  from: string; to: string;
  ubeyaTotal: number; oursTotal: number;
  matched: Line[]; different: Line[]; onlyUbeya: Line[]; onlyOurs: Line[];
  error?: string;
} | null;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export async function compare(_: CompareResult, form: FormData): Promise<CompareResult> {
  await requireManager();
  const file = form.get("file") as File | null;
  const empty = { from: "", to: "", ubeyaTotal: 0, oursTotal: 0, matched: [], different: [], onlyUbeya: [], onlyOurs: [] };
  if (!file || !file.size) return { ...empty, error: "Choose Ubeya's Detailed payroll report first." };
  const rows = (await readSheet(file)).filter((r) => r["first name"] || r["last name"]);
  const ubeya = rows.map((r) => ({
    name: `${r["first name"]} ${r["last name"]}`.trim(),
    key: norm(`${r["first name"]}${r["last name"]}`),
    date: toIsoDate(r["date"]) ?? "",
    site: r["event name"] || r["location"] || "",
    hours: Number(r["total time"]) || 0,
  })).filter((u) => u.date);
  if (!ubeya.length) return { ...empty, error: "No shifts found. Is this Ubeya's Detailed payroll report?" };

  const dates = ubeya.map((u) => u.date).sort();
  const from = dates[0], to = dates[dates.length - 1];
  const supabase = await createClient();
  const ours = (await loadTimesheet(supabase, from, to)).filter((r) => Date.parse(r.rosteredStart) <= Date.now());

  const pool = ours.map((o) => ({
    name: `${o.firstName} ${o.lastName}`, key: norm(o.firstName + o.lastName), date: londonDate(o.rosteredStart),
    site: o.site, hours: o.hours, approved: o.approved, used: false,
  }));
  const result: NonNullable<CompareResult> = { ...empty, from, to,
    ubeyaTotal: ubeya.reduce((t, u) => t + u.hours, 0),
    oursTotal: pool.reduce((t, o) => t + (o.hours ?? 0), 0) };

  for (const u of ubeya) {
    const m = pool.find((o) => !o.used && o.key === u.key && o.date === u.date);
    if (!m) { result.onlyUbeya.push({ name: u.name, date: u.date, site: u.site, ubeya: u.hours, ours: null }); continue; }
    m.used = true;
    const line = { name: u.name, date: u.date, site: m.site || u.site, ubeya: u.hours, ours: m.hours, approved: m.approved };
    if (m.hours !== null && Math.abs(m.hours - u.hours) <= 0.05) result.matched.push(line);
    else result.different.push(line);
  }
  for (const o of pool.filter((p) => !p.used)) result.onlyOurs.push({ name: o.name, date: o.date, site: o.site, ubeya: null, ours: o.hours, approved: o.approved });
  return result;
}
