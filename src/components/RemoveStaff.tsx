"use client";

import { useState } from "react";
import { removeStaff } from "@/app/(app)/shifts/actions";
import { REMOVAL_LABEL } from "@/lib/removal";

/** "Remove" for someone booked on a shift. Opens to ask why before it does anything. */
export default function RemoveStaff({ shiftId, profileId, name, clockedIn }: { shiftId: string; profileId: string; name: string; clockedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <button type="button" className="btn-secondary" aria-label={`Remove ${name}`} onClick={() => setOpen(true)}>Remove</button>;
  return (
    <form action={removeStaff.bind(null, shiftId, profileId)} className="basis-full rounded-lg bg-slate-50 p-3 space-y-3">
      <p className="font-medium">Why are you removing {name}?</p>
      {clockedIn && <p className="text-amber-700">They&apos;ve clocked in. Removing them takes their hours for this shift off timesheets and pay.</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block"><span className="label">Reason</span>
          <select name="removal_reason" required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} className="input">
            <option value="" disabled>Choose...</option>
            {Object.entries(REMOVAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Details{reason === "other" ? "" : " (optional)"}</span>
          <input name="removal_note" required={reason === "other"} maxLength={500} className="input" />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn">Remove from shift</button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Keep them on</button>
      </div>
    </form>
  );
}
