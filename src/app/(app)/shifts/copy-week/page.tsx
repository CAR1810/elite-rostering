import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isStaying } from "@/lib/replies";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc, weekStart } from "@/lib/time";
import CopyWeekForm from "./CopyWeekForm";

export default async function CopyWeekPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  await requireManager();
  const week = weekStart((await searchParams).week);
  const lastWeek = addDays(week, -7);
  const supabase = await createClient();
  const [{ data: source }, { count: existing }] = await Promise.all([
    supabase.from("shifts").select("starts_at, shift_applications(profile_id, status, response, release_requested_at)")
      .gte("starts_at", londonToUtc(lastWeek, "00:00").toISOString()).lt("starts_at", londonToUtc(week, "00:00").toISOString()).neq("status", "cancelled"),
    supabase.from("shifts").select("id", { count: "exact", head: true })
      .gte("starts_at", londonToUtc(week, "00:00").toISOString()).lt("starts_at", londonToUtc(addDays(week, 7), "00:00").toISOString()).neq("status", "cancelled"),
  ]);
  const all = source ?? [];
  const toCopy = all.filter((s) => londonToUtc(addDays(londonDate(s.starts_at), 7), fmtTime(s.starts_at)) > new Date());
  const bookings = toCopy.flatMap((s) => s.shift_applications.filter(isStaying));
  const started = all.length - toCopy.length;

  return (
    <div className="space-y-4 max-w-2xl">
      <Link href={`/shifts?week=${week}`} className="block w-fit text-sm underline">← Back to rota</Link>
      <div className="card space-y-1">
        <h1 className="text-xl font-semibold">Copy last week&apos;s rota</h1>
        <p>From the week of {fmtDay(lastWeek)} into the week of <b>{fmtDay(week)}</b></p>
        <p className="text-sm text-slate-600">{toCopy.length} shift{toCopy.length === 1 ? "" : "s"} to copy. The times, roles, job types, rates, uniform and notes are copied too. Cancelled shifts are left out.</p>
        {started > 0 && <p className="text-sm text-slate-600">{started} more would already have started, so {started === 1 ? "it won't" : "they won't"} be copied.</p>}
      </div>
      <CopyWeekForm key={week} week={week} shifts={toCopy.length} existing={existing ?? 0} bookings={bookings.length} people={new Set(bookings.map((b) => b.profile_id)).size} />
    </div>
  );
}
