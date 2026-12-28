"use client";

// Patrol checkpoints reached while the phone has no signal, kept on the phone and sent when it's back.
import { createClient } from "@/lib/supabase/client";
import { looksLikeNetwork, NetworkError, QUEUE_EVENT } from "@/lib/clockQueue";

export type PatrolRecord = {
  id: string;
  shiftId: string;
  checkpointId: string;
  checkpointName: string;
  code: string | null; // null = couldn't scan, see note
  note: string | null;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  takenAt: string;
  error?: string; // set when the server refused it (not a signal problem)
};

const KEY = "patrol-queue";

export function listPatrolQueue(): PatrolRecord[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
}
function write(items: PatrolRecord[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(QUEUE_EVENT));
}
export const savePatrol = (r: PatrolRecord) => write([...listPatrolQueue().filter((x) => x.id !== r.id), r]);
export const removePatrol = (id: string) => write(listPatrolQueue().filter((x) => x.id !== id));

/** Record a checkpoint. Throws NetworkError when there's no signal. */
export async function sendPatrol(r: PatrolRecord) {
  const { error } = await createClient().rpc("record_checkpoint", {
    p_id: r.id, p_shift: r.shiftId, p_checkpoint: r.checkpointId, p_code: r.code, p_note: r.note,
    p_lat: r.lat, p_lng: r.lng, p_accuracy: r.accuracy, p_taken_at: r.takenAt,
  });
  if (error) throw !error.code && looksLikeNetwork(error.message) ? new NetworkError(error.message) : new Error(error.message);
}

let flushing = false;
/** Try to send everything waiting. Returns true if anything was sent. */
export async function flushPatrolQueue(): Promise<boolean> {
  if (flushing || !navigator.onLine) return false;
  flushing = true;
  let sent = false;
  try {
    for (const r of listPatrolQueue().filter((x) => !x.error)) {
      try {
        await sendPatrol(r);
        removePatrol(r.id);
        sent = true;
      } catch (e) {
        if (e instanceof NetworkError) break; // still no signal; try again later
        savePatrol({ ...r, error: e instanceof Error ? e.message : "Couldn't be recorded." });
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
