import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isStaying } from "@/lib/replies";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc } from "@/lib/time";
import CopyShiftForm from "./CopyShiftForm";

export default async function CopyShiftPage({ params }: { params: Promise<{ id: string }> }) {
  await requireManager();
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("shifts")
    .select("*, sites(name), positions(name), shift_applications(profile_id, status, response, release_requested_at, profiles!shift_applications_profile_id_fkey(first_name, last_name))")
    .eq("id", id).maybeSingle();
  if (!data) notFound();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s: any = data;

  // Upcoming dates that already have this shift, so it isn't copied twice by mistake
  const { data: same } = await supabase.from("shifts").select("starts_at")
    .eq("site_id", s.site_id).eq("position_id", s.position_id).neq("status", "cancelled")
    .gt("starts_at", new Date().toISOString()).order("starts_at");
  const start = fmtTime(s.starts_at);
  const taken = (same ?? []).filter((x) => fmtTime(x.starts_at) === start).map((x) => londonDate(x.starts_at));

  const today = londonDate(new Date());
  const min = londonToUtc(today, start) > new Date() ? today : addDays(today, 1);

  return (
    <div className="space-y-4 max-w-2xl">
      <Link href={`/shifts/${id}`} className="block w-fit text-sm underline">← Back to shift</Link>
      <div className="card space-y-1">
        <h1 className="text-xl font-semibold">Copy to other dates</h1>
        {s.event_name && <p className="text-sm font-medium text-slate-700">{s.event_name}</p>}
        <p>{s.positions?.name} · {s.sites?.name}</p>
        <p className="text-sm text-slate-600">{fmtDay(s.starts_at)}, {start}–{fmtTime(s.ends_at)} · {s.officers_needed} staff needed</p>
        <p className="text-sm text-slate-600">The times, role, job type, rates, uniform and notes are copied too.</p>
      </div>
      <CopyShiftForm
        shiftId={id} min={min} month={londonDate(s.starts_at) > min ? londonDate(s.starts_at) : min} taken={taken}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        staff={s.shift_applications.filter(isStaying).map((a: any) => `${a.profiles.first_name} ${a.profiles.last_name}`)}
      />
    </div>
  );
}
