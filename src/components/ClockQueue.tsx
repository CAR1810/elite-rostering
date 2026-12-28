"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ClockRecord, flushQueue, listQueue, QUEUE_EVENT, removeFromQueue } from "@/lib/clockQueue";
import { flushIncidents, type IncidentRecord, listIncidents, removeIncident, saveIncident } from "@/lib/incidentQueue";
import { flushPatrolQueue, listPatrolQueue, PatrolRecord, removePatrol } from "@/lib/patrolQueue";

const ukTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", hour: "2-digit", minute: "2-digit" });

/** Sends clock-ins, patrol checkpoints and incident reports saved while offline, and tells the officer what's waiting or what failed. */
export default function ClockQueue({ profileId }: { profileId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<ClockRecord[]>([]);

  const [patrols, setPatrols] = useState<PatrolRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);

  const refresh = useCallback(async () => {
    setPatrols(listPatrolQueue());
    setItems(await listQueue());
    setIncidents(await listIncidents(profileId));
  }, [profileId]);
  const flush = useCallback(async () => {
    // Clock-ins first: a checkpoint only counts once the officer is clocked in
    const clocked = await flushQueue();
    if ((await flushPatrolQueue()) || clocked) router.refresh();
    refresh();
    // Last, because photos can be slow to send
    if (await flushIncidents(profileId)) router.refresh();
    refresh();
  }, [router, refresh, profileId]);

  useEffect(() => {
    if (typeof indexedDB === "undefined") return;
    // The service worker keeps the home page on the phone so it opens with no signal
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    // ...and an up-to-date incident form, with the officer's latest shifts on it
    const saveForm = () => navigator.onLine && navigator.serviceWorker?.ready.then((r) => r.active?.postMessage("save-incident-form"));
    saveForm();
    flush();
    const timer = setInterval(flush, 30000);
    const onVisible = () => { if (document.visibilityState === "visible") { saveForm(); flush(); } };
    window.addEventListener("online", flush);
    window.addEventListener(QUEUE_EVENT, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", flush);
      window.removeEventListener(QUEUE_EVENT, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [flush, refresh]);

  const waiting = items.filter((r) => !r.error);
  const failed = items.filter((r) => r.error);
  const patrolsWaiting = patrols.filter((r) => !r.error).length;
  const reportsWaiting = incidents.filter((r) => !r.error).length;
  if (!items.length && !patrols.length && !incidents.length) return null;

  return (
    <div className="mb-4 space-y-2">
      {waiting.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-wrap items-center gap-3">
          <span className="grow">
            <b>{waiting.length === 1 ? "1 clock-in or out" : `${waiting.length} clock-ins or outs`} saved on this phone</b>, waiting for signal to send.
            Keep the app open when you&apos;re back online.
          </span>
          <button onClick={flush} className="btn-secondary">Send now</button>
        </div>
      )}
      {patrolsWaiting > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-wrap items-center gap-3">
          <span className="grow"><b>{patrolsWaiting} patrol checkpoint{patrolsWaiting === 1 ? "" : "s"} saved on this phone</b>, waiting for signal to send.</span>
          <button onClick={flush} className="btn-secondary">Send now</button>
        </div>
      )}
      {reportsWaiting > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-wrap items-center gap-3">
          <span className="grow">
            <b>{reportsWaiting} incident report{reportsWaiting === 1 ? "" : "s"} saved on this phone</b>, waiting for signal to send.
            The office hasn&apos;t seen {reportsWaiting === 1 ? "it" : "them"} yet, so phone if it&apos;s urgent.
          </span>
          <button onClick={flush} className="btn-secondary">Send now</button>
        </div>
      )}
      {incidents.filter((r) => r.error).map((r) => {
        const field = (k: string) => r.fields.find(([name]) => name === k)?.[1];
        return (
          <div key={r.id} className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 space-y-2">
            <p><b>Your incident report ({field("kind")}) wasn&apos;t accepted.</b> {r.error}</p>
            <details>
              <summary>Read what you wrote</summary>
              <p className="mt-2 whitespace-pre-wrap break-words">
                {[`${field("date")} ${field("time")}`, field("location"), field("description"), field("people"), field("action_taken"), field("services_ref")].filter(Boolean).join("\n\n")}
              </p>
            </details>
            <div className="flex gap-3">
              <button onClick={async () => { await saveIncident({ ...r, error: undefined }); flush(); }} className="btn-secondary">Try again</button>
              <button onClick={() => confirm("Delete this report from your phone? The office doesn't have it.") && removeIncident(r.id)} className="btn-secondary">Delete</button>
            </div>
          </div>
        );
      })}
      {patrols.filter((r) => r.error).map((r) => (
        <div key={r.id} className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex flex-wrap items-center gap-3">
          <span className="grow"><b>Checkpoint {r.checkpointName} ({ukTime(r.takenAt)}) couldn&apos;t be recorded.</b> {r.error}</span>
          <button onClick={() => removePatrol(r.id)} className="btn-secondary">Dismiss</button>
        </div>
      ))}
      {failed.map((r) => (
        <div key={r.id} className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex flex-wrap items-center gap-3">
          <span className="grow">
            <b>Your clock {r.action} at {r.siteName} ({ukTime(r.takenAt)}) couldn&apos;t be recorded.</b> {r.error} Please call the office.
          </span>
          <button onClick={() => removeFromQueue(r.id)} className="btn-secondary">Dismiss</button>
        </div>
      ))}
    </div>
  );
}
