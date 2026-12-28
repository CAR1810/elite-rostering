import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { londonDate } from "@/lib/time";
import type { Balance } from "@/lib/holidays";

/** Approved time off in one leave year, for payroll and the 6-year holiday records. */
export async function GET(req: Request) {
  const me = await requireManager();
  const supabase = await createClient();
  const day = new URL(req.url).searchParams.get("day") || londonDate(new Date());
  const { data: bal, error: bErr } = await supabase.rpc("holiday_balances", { p_day: day }).eq("profile_id", me.id);
  const year = (bal as Balance[] | null)?.[0];
  if (bErr || !year) return new Response(bErr?.message ?? "Choose your leave year on the Holidays page first", { status: 400 });
  // shortcut: up to 1,000 rows (the API's page size). Page through it if a year ever has more.
  const { data, error } = await supabase.from("holiday_requests")
    .select("from_date, to_date, hours, decided_at, profiles!holiday_requests_profile_id_fkey(first_name, last_name)")
    .eq("status", "approved").gte("from_date", year.year_start).lte("from_date", year.year_end).order("from_date");
  if (error) return new Response(error.message, { status: 500 });
  const uk = (d: string) => d.split("-").reverse().join("/");
  const rows = (data ?? []).map((r) => {
    const p = r.profiles as unknown as { first_name: string; last_name: string };
    return [p.first_name, p.last_name, uk(r.from_date), uk(r.to_date), r.hours, uk(londonDate(r.decided_at!))];
  });
  const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [["First Name", "Last Name", "First day off", "Last day off", "Paid holiday hours", "Approved on"], ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  return new Response("﻿" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="Holiday taken - ${year.year_start} - ${year.year_end}.csv"` },
  });
}
