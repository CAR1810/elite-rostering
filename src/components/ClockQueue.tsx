"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ClockRecord, flushQueue, listQueue, QUEUE_EVENT, removeFromQueue } from "@/lib/clockQueue";
import { flushPatrolQueue, listPatrolQueue, PatrolRecord, removePatrol } from "@/lib/patrolQueue";

const ukTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", hour: "2-digit", minute: "2-digit" });

/** Sends clock-ins and patrol checkpoints saved while offline, and tells the officer what's waiting or what failed. */
export default function ClockQueue() {
  const router = useRouter();
  const [items, setItems] = useState<ClockRecord[]>([]);

  const [patrols, setPatrols] = useState<PatrolRecord[]>([]);

  const refresh = useCallback(async () => { setPatrols(listPatrolQueue()); setItems(await listQueue()); }, []);
  const flush = useCallback(async () => {
    // Clock-ins first: a checkpoint only counts once the officer is clocked in
    const clocked = await flushQueue();
    if ((await flushPatrolQueue()) || clocked) router.refresh();
    refresh();
  }, [router, refresh]);

  useEffect(() => {
    if (typeof indexedDB === "undefined") return;
    // The service worker keeps the home page on the phone so it opens with no signal
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    flush();
    const timer = setInterval(flush, 30000);
    const onVisible = () => document.visibilityState === "visible" && flush();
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
  if (!items.length && !patrols.length) return null;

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
