"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ImageUpload from "./ImageUpload";
import { INCIDENT_KINDS, SERVICES } from "@/lib/incidents";
import { reportIncident } from "@/app/(app)/me/incidents/actions";

export default function IncidentForm({ profileId, shifts, date, time }: {
  profileId: string; shifts: { id: string; label: string }[]; date: string; time: string;
}) {
  const router = useRouter();
  const [id] = useState(() => crypto.randomUUID());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      const res = await reportIncident(id, new FormData(e.currentTarget));
      if (!res.error) return router.push("/me/incidents?sent=1");
      setError(res.error);
    } catch {
      setError("Not sent. Check your signal and press Send again. What you've written is still here.");
    }
    setSending(false);
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <label className="block"><span className="label">Shift</span>
        <select name="shift_id" className="input" defaultValue={shifts[0].id}>
          {shifts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="block"><span className="label">What kind of incident?</span>
        <select name="kind" required className="input" defaultValue="">
          <option value="" disabled>Choose one</option>
          {INCIDENT_KINDS.map((k) => <option key={k}>{k}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="label">Date it happened</span><input name="date" type="date" required defaultValue={date} max={date} className="input" /></label>
        <label className="block"><span className="label">Time</span><input name="time" type="time" required defaultValue={time} className="input" /></label>
      </div>
      <label className="block"><span className="label">Where on site? (optional)</span><input name="location" maxLength={300} className="input" placeholder="e.g. main entrance" /></label>
      <label className="block"><span className="label">What happened?</span>
        <textarea name="description" required rows={6} maxLength={8000} className="input" placeholder="Facts in the order they happened: what you saw, heard and did" />
      </label>
      <label className="block"><span className="label">People involved and witnesses (optional)</span>
        <textarea name="people" rows={3} maxLength={4000} className="input" placeholder="Names if you know them, or a description" />
      </label>
      <label className="block"><span className="label">What was done about it? (optional)</span>
        <textarea name="action_taken" rows={3} maxLength={4000} className="input" placeholder="e.g. first aid given, store manager told, items recovered" />
      </label>
      <fieldset className="space-y-2">
        <legend className="label">Emergency services called (tick any)</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {SERVICES.map((s) => <label key={s} className="flex items-center gap-2 py-1"><input type="checkbox" name="services" value={s} /> {s}</label>)}
        </div>
        <input name="services_ref" maxLength={200} className="input" aria-label="Crime or incident reference number" placeholder="Crime or incident reference number, if you have one" />
      </fieldset>
      <div className="grid sm:grid-cols-3 gap-3">
        {[1, 2, 3].map((n) => <ImageUpload key={n} profileId={profileId} kind={`incident-${n}`} name="photo" label={`Photo ${n} (optional)`} />)}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <button className="btn w-full py-3" disabled={sending}>{sending ? "Sending..." : "Send report to the office"}</button>
      <p className="text-xs text-slate-500">Only you and the office managers can read this. You can&apos;t change it once it&apos;s sent; message the office if something needs correcting.</p>
    </form>
  );
}
