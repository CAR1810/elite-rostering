"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ImageUpload from "./ImageUpload";
import { INCIDENT_KINDS, SERVICES } from "@/lib/incidents";
import { NetworkError, QUEUE_EVENT } from "@/lib/clockQueue";
import { type IncidentRecord, listIncidents, saveIncident, sendIncident } from "@/lib/incidentQueue";
import { fmtTime, londonDate } from "@/lib/time";

export default function IncidentForm({ profileId, shifts, date, time }: {
  profileId: string; shifts: { id: string; label: string }[]; date: string; time: string;
}) {
  const router = useRouter();
  const [id, setId] = useState(() => crypto.randomUUID());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(""); // id of the report waiting on the phone
  const photos = useRef(new Map<string, Blob>()); // photos with no signal to upload them yet
  // The page may be a copy saved on the phone days ago, so take today's date and time from the phone
  const [now, setNow] = useState({ date, time, max: date });
  useEffect(() => {
    const today = londonDate(new Date());
    setNow({ date: today, time: fmtTime(new Date()), max: today });
  }, []);

  // Once the saved report has gone, or been refused (the banner says why), stop saying it's waiting
  useEffect(() => {
    if (!saved) return;
    const check = async () => {
      const r = (await listIncidents(profileId)).find((x) => x.id === saved);
      if (r && !r.error) return;
      setSaved("");
      if (!r) router.push("/me/incidents?sent=1");
    };
    window.addEventListener(QUEUE_EVENT, check);
    return () => window.removeEventListener(QUEUE_EVENT, check);
  }, [saved, profileId, router]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSending(true);
    setError("");
    const fields = [...new FormData(e.currentTarget)].filter((f): f is [string, string] => typeof f[1] === "string");
    const report: IncidentRecord = {
      id, profileId, fields, savedAt: Date.now(),
      photos: fields.filter(([k, v]) => k === "photo" && photos.current.has(v)).map(([, path]) => ({ path, blob: photos.current.get(path)! })),
    };
    try {
      await sendIncident(report);
      return router.push("/me/incidents?sent=1");
    } catch (err) {
      if (!(err instanceof NetworkError)) setError((err as Error).message);
      else try {
        await saveIncident(report);
        setSaved(id);
        setId(crypto.randomUUID()); // the next report is a new one
      } catch {
        setError("Not sent, and it couldn't be saved on this phone. Keep this page open and press Send again when you have signal.");
      }
    }
    setSending(false);
  }

  if (saved) return (
    <div role="status" className="card border-amber-200 bg-amber-50 text-sm text-amber-900 space-y-2">
      <p><b>Your report is saved on this phone. The office doesn&apos;t have it yet.</b></p>
      <p>It sends by itself once you have signal and the app is open. If it&apos;s urgent, phone the office as soon as you can.</p>
      {/* A full link gives a fresh, empty form */}
      <a href="/me/incidents" className="underline">Report another</a>
    </div>
  );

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
        <label className="block"><span className="label">Date it happened</span><input name="date" type="date" required value={now.date} max={now.max} onChange={(e) => setNow({ ...now, date: e.target.value })} className="input" /></label>
        <label className="block"><span className="label">Time</span><input name="time" type="time" required value={now.time} onChange={(e) => setNow({ ...now, time: e.target.value })} className="input" /></label>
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
        {[1, 2, 3].map((n) => <ImageUpload key={n} profileId={profileId} kind={`incident-${n}`} name="photo" label={`Photo ${n} (optional)`}
          onOffline={(path, blob) => photos.current.set(path, blob)} />)}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <button className="btn w-full py-3" disabled={sending}>{sending ? "Sending..." : "Send report to the office"}</button>
      <p className="text-xs text-slate-500">Only you and the office managers can read this. You can&apos;t change it once it&apos;s sent; message the office if something needs correcting. With no signal, it&apos;s kept on this phone until it can be sent.</p>
    </form>
  );
}
