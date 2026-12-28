"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import ClientSitePicker, { type Site } from "@/components/ClientSitePicker";
import { editShift, type EditResult } from "../../actions";

type Props = {
  shift: { id: string; siteId: string; positionId: string; jobType: string | null; date: string; start: string; end: string; needed: number; notes: string | null; eventName: string | null };
  sites: Site[]; positions: { id: string; name: string }[]; staff: string[];
  startTimes: number; clockedIn: boolean; approved: boolean;
};

export default function EditShiftForm({ shift: s, sites, positions, staff, startTimes, clockedIn, approved }: Props) {
  const [result, action, pending] = useActionState<EditResult, FormData>(editShift.bind(null, s.id), null);

  return (
    // onSubmit, not action: React clears a form after its action, which would lose the manager's changes when a reason is needed
    <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => action(f)); }}>
      {clockedIn && (
        <p className="text-sm text-amber-800">
          Someone has clocked in, so the date, start time, site and role can&apos;t be changed.
          {approved && " A timesheet has been approved too, so the end time can't be changed either."}
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div><label className="label" htmlFor="date">Date</label><input id="date" name="date" type="date" required defaultValue={s.date} disabled={clockedIn} className="input" /></div>
        <div><label className="label" htmlFor="start">Start</label><input id="start" name="start" type="time" required defaultValue={s.start} disabled={clockedIn} className="input" /></div>
        <div><label className="label" htmlFor="end">End</label><input id="end" name="end" type="time" required defaultValue={s.end} disabled={approved} className="input" /></div>
        <div><label className="label" htmlFor="needed">Staff needed</label><input id="needed" name="officers_needed" type="number" min={1} required defaultValue={s.needed} className="input" /></div>
        <p className="sm:col-span-4 text-xs text-slate-500">An end time earlier than the start finishes the next day.</p>
        <ClientSitePicker sites={sites} siteId={s.siteId} jobType={s.jobType ?? ""} siteLocked={clockedIn} />
        <div>
          <label className="label" htmlFor="position">Role</label>
          <select id="position" name="position_id" required defaultValue={s.positionId} disabled={clockedIn} className="input">
            {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {!clockedIn && <p className="sm:col-span-4 text-xs text-slate-500">If you change the site or role, the pay, charge, uniform, check calls and patrols change to the new site&apos;s usual ones, except any set by hand for this shift.</p>}
        <div className="sm:col-span-4">
          <label className="label" htmlFor="event_name">Event name (optional)</label>
          <input id="event_name" name="event_name" defaultValue={s.eventName ?? ""} className="input" />
          {startTimes > 1 && <p className="mt-1 text-xs text-slate-500">This event has {startTimes} start times. The name changes on all of them; everything else here changes only this one.</p>}
        </div>
        <div className="sm:col-span-4"><label className="label" htmlFor="notes">Notes for officers</label><textarea id="notes" name="notes" rows={2} defaultValue={s.notes ?? ""} className="input" /></div>
      </div>

      {staff.length > 0 && <p className="text-sm text-slate-600">Booked: {staff.join(", ")}. If you change the date, times, site or role, they&apos;re told and, if the shift hasn&apos;t started, asked to accept again.</p>}

      {result?.broken && (
        <div role="alert" className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-medium">Not saved yet. With these changes:</p>
          <ul className="list-disc pl-5">{result.broken.map((b) => <li key={b.name}>{b.name}: {b.issues.join("; ")}</li>)}</ul>
          <label className="label" htmlFor="reason">Reason for keeping them booked</label>
          <input id="reason" name="reason" required className="input" />
          <p>Or <Link href={`/shifts/${s.id}`} className="underline">go back to the shift</Link> and remove them first.</p>
        </div>
      )}
      {result?.error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">{result.error}</p>}
      <div className="flex gap-2">
        <button className="btn disabled:opacity-50" disabled={pending}>{pending ? "Saving..." : result?.broken ? "Save anyway" : "Save changes"}</button>
        <Link href={`/shifts/${s.id}`} className="btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
