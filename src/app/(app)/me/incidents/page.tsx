import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { INCIDENT_SELECT } from "@/lib/incidents";
import { fmtDay, fmtTime, londonDate } from "@/lib/time";
import IncidentForm from "@/components/IncidentForm";
import IncidentDetails from "@/components/IncidentDetails";

export default async function MyIncidents({ searchParams }: { searchParams: Promise<{ sent?: string; offline?: string }> }) {
  const me = await getMe();
  // offline: the copy the phone keeps for when there's no signal, so no past reports on it
  const { sent, offline } = await searchParams;
  const supabase = await createClient();
  const now = new Date();
  // Same window as the database rule: 1 hour before the start until 7 days after the end
  const [{ data: booked }, { data: reports }] = await Promise.all([
    supabase.from("shift_applications").select("shifts!inner(id, starts_at, ends_at, sites(name))")
      .eq("profile_id", me.id).eq("status", "confirmed").neq("response", "declined").neq("shifts.status", "cancelled")
      .lte("shifts.starts_at", new Date(now.getTime() + 3600000).toISOString())
      .gte("shifts.ends_at", new Date(now.getTime() - 7 * 864e5).toISOString()),
    supabase.from("incidents").select(INCIDENT_SELECT).eq("reporter_id", me.id).order("created_at", { ascending: false }).limit(50),
  ]);
  const shifts = (booked ?? []).map((b) => b.shifts as unknown as { id: string; starts_at: string; ends_at: string; sites: { name: string } | null })
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
    .map((s) => ({ id: s.id, label: `${s.sites?.name ?? "Site"}, ${fmtDay(s.starts_at)} ${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)}` }));

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Report an incident</h1>
      {sent
        ? <p role="status" className="card border-green-300 bg-green-50 text-sm">Report sent to the office. If it&apos;s urgent, phone them too. {/* A full link gives a fresh, empty form */}<a href="/me/incidents" className="underline">Report another</a></p>
        : <>
            <p className="card border-red-200 bg-red-50 text-sm text-red-900"><b>In an emergency call 999 first</b>, then phone the office. Fill this in once everyone is safe.</p>
            {shifts.length
              ? <IncidentForm profileId={me.id} shifts={shifts} date={londonDate(now)} time={fmtTime(now)} />
              : <p className="card text-sm text-slate-600">You can report an incident from 1 hour before a shift until 7 days after it ends. You have no shifts in that time, so please message or phone the office.</p>}
          </>}
      {!offline && !!reports?.length && (
        <section className="space-y-2">
          <h2 className="font-semibold">My reports</h2>
          {reports.map((i) => (
            <details key={i.id} className="card p-4">
              <summary className="text-sm"><b>{i.kind}</b> · {i.shifts?.sites?.name ?? "Site"} · {fmtDay(i.occurred_at)} <span className={`pill ml-1 ${i.reviewed_at ? "pill-green" : ""}`}>{i.reviewed_at ? "Reviewed" : "Sent"}</span></summary>
              <div className="mt-3 border-t pt-3"><IncidentDetails i={i} /></div>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
