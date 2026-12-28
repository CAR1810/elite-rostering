import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isStaying } from "@/lib/replies";
import { fmtDay, fmtTime, londonDate } from "@/lib/time";
import EditShiftForm from "./EditShiftForm";

export default async function EditShiftPage({ params }: { params: Promise<{ id: string }> }) {
  await requireManager();
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("shifts")
    .select("*, sites(name), positions(name), attendance(approved_at), shift_applications(status, response, release_requested_at, profiles!shift_applications_profile_id_fkey(first_name, last_name))")
    .eq("id", id).maybeSingle();
  if (!data) notFound();
  if (data.status === "cancelled") redirect(`/shifts/${id}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s: any = data;
  const [{ data: sites }, { data: positions }, { count: sameEvent }] = await Promise.all([
    supabase.from("sites").select("id, name, client_id, job_type, clients(name)").or(`active.eq.true,id.eq.${s.site_id}`).order("name"),
    supabase.from("positions").select("id, name").order("name"),
    supabase.from("shifts").select("id", { count: "exact", head: true }).eq("event_id", s.event_id ?? id).neq("status", "cancelled"),
  ]);

  return (
    <div className="space-y-4 max-w-3xl">
      <Link href={`/shifts/${id}`} className="block w-fit text-sm underline">← Back to shift</Link>
      <div>
        <h1 className="text-2xl font-semibold">Edit shift</h1>
        <p className="text-sm text-slate-600">{s.positions?.name} at {s.sites?.name}, {fmtDay(s.starts_at)} {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)}</p>
      </div>
      <EditShiftForm
        shift={{
          id, siteId: s.site_id, positionId: s.position_id, jobType: s.job_type, date: londonDate(s.starts_at), start: fmtTime(s.starts_at), end: fmtTime(s.ends_at),
          needed: s.officers_needed, notes: s.notes, eventName: s.event_name,
        }}
        sites={sites ?? []} positions={positions ?? []} startTimes={sameEvent ?? 0}
        clockedIn={s.attendance.length > 0} approved={s.attendance.some((a: { approved_at: string | null }) => a.approved_at)}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        staff={s.shift_applications.filter(isStaying).map((a: any) => `${a.profiles.first_name} ${a.profiles.last_name}`)}
      />
    </div>
  );
}
