import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { INCIDENT_SELECT } from "@/lib/incidents";
import { fmtDay, fmtTime } from "@/lib/time";
import IncidentDetails from "@/components/IncidentDetails";
import { reviewIncident } from "../actions";

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  await requireManager();
  const { id } = await params;
  const supabase = await createClient();
  const { data: i } = await supabase.from("incidents")
    .select(`${INCIDENT_SELECT}, reporter:profiles!incidents_reporter_id_fkey(id, first_name, last_name, phone), reviewer:profiles!incidents_reviewed_by_fkey(first_name, last_name)`)
    .eq("id", id).maybeSingle();
  if (!i) notFound();

  return (
    <div className="space-y-4 max-w-3xl">
      <Link href="/incidents" className="text-sm underline">All incident reports</Link>
      <div>
        <h1 className="text-2xl font-semibold">{i.kind}</h1>
        <p className="text-sm text-slate-600">
          Report {i.ref} · {i.shifts?.sites?.name} · <Link className="underline" href={`/shifts/${i.shift_id}`}>shift on {fmtDay(i.shifts.starts_at)}</Link>
        </p>
        <p className="text-sm text-slate-600">
          Sent by <Link className="underline" href={`/staff/${i.reporter.id}`}>{i.reporter.first_name} {i.reporter.last_name}</Link>
          {i.reporter.phone && <> (<a className="underline" href={`tel:${i.reporter.phone}`}>{i.reporter.phone}</a>)</>} on {fmtDay(i.created_at)} at {fmtTime(i.created_at)}
        </p>
      </div>
      <section className="card"><IncidentDetails i={i} /></section>
      <form action={reviewIncident.bind(null, id)} className="card space-y-3">
        <h2 className="font-semibold">Office review</h2>
        {i.reviewed_at && <p className="text-sm text-green-700">Reviewed by {i.reviewer?.first_name} {i.reviewer?.last_name} on {fmtDay(i.reviewed_at)} at {fmtTime(i.reviewed_at)}</p>}
        <label className="block"><span className="label">Notes and follow-up</span>
          <textarea name="manager_notes" rows={4} defaultValue={i.manager_notes ?? ""} className="input" />
        </label>
        <div className="flex flex-wrap gap-2">
          {!i.reviewed_at && <button name="set" value="reviewed" className="btn">Save and mark reviewed</button>}
          <button name="set" value="notes" className="btn-secondary">Save notes</button>
          {i.reviewed_at && <button name="set" value="reopen" className="btn-secondary">Reopen</button>}
        </div>
      </form>
    </div>
  );
}
