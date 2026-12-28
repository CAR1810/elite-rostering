"use client";

// Clock-ins and clock-outs saved on the phone when there's no signal, sent when it's back.
import { createClient } from "@/lib/supabase/client";

export type ClockRecord = {
  id: string;
  shiftId: string;
  profileId: string;
  action: "in" | "out";
  siteName: string;
  lat: number;
  lng: number;
  accuracy: number;
  takenAt: string; // ISO time the photo was taken
  path: string;
  photo: Blob;
  error?: string; // set when the server refused it (not a signal problem)
};

const DB = "elite-rota";
const STORE = "clock-queue";
export const QUEUE_EVENT = "clock-queue-changed";

function db(name: string, store: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, name = DB, store = STORE): Promise<T> {
  const d = await db(name, store);
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const r = fn(t.objectStore(store));
    // Only "complete" means it's really on the phone; a full phone aborts after the request succeeds
    t.oncomplete = () => { d.close(); resolve(r.result); };
    t.onabort = () => { d.close(); reject(t.error ?? r.error); };
  });
}

const changed = () => window.dispatchEvent(new Event(QUEUE_EVENT));

export async function listQueue(): Promise<ClockRecord[]> {
  try { return (await tx("readonly", (s) => s.getAll())) as ClockRecord[]; } catch { return []; }
}
export async function saveToQueue(r: ClockRecord) { await tx("readwrite", (s) => s.put(r)); changed(); }
export async function removeFromQueue(id: string) { await tx("readwrite", (s) => s.delete(id)); changed(); }

/** A signal problem (try again later), as opposed to the server refusing the clock-in. */
export class NetworkError extends Error {}

export const looksLikeNetwork = (msg: string) => !navigator.onLine || /fetch|network|load failed|timed? ?out|connection/i.test(msg);

/** Weak signal can leave a request hanging: give up waiting after 30 seconds. */
export const withTimeout = <T>(p: PromiseLike<T>): Promise<T> =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new NetworkError("timed out")), 30000))]);

/** Upload the photo and record the clock-in/out. Throws NetworkError when there's no signal. */
export async function sendClock(r: ClockRecord): Promise<void> {
  const supabase = createClient();
  try {
    const up = await supabase.storage.from("staff-documents").upload(r.path, r.photo, { contentType: "image/jpeg" });
    // "already exists" means an earlier attempt uploaded it before the signal dropped
    if (up.error && !/exist|duplicate/i.test(up.error.message)) {
      throw looksLikeNetwork(up.error.message) ? new NetworkError(up.error.message) : new Error("Photo upload failed. Try again.");
    }
    const { error } = await supabase.rpc("clock_at", {
      p_shift: r.shiftId, p_action: r.action, p_lat: r.lat, p_lng: r.lng, p_accuracy: r.accuracy, p_photo: r.path, p_taken_at: r.takenAt,
    });
    if (error) throw error.code ? new Error(error.message) : looksLikeNetwork(error.message) ? new NetworkError(error.message) : new Error(error.message);
  } catch (e) {
    if (e instanceof TypeError) throw new NetworkError(String(e));
    throw e;
  }
}

let flushing = false;
/** Try to send everything waiting. Returns true if anything was sent. */
export async function flushQueue(): Promise<boolean> {
  if (flushing || !navigator.onLine) return false;
  flushing = true;
  let sent = false;
  try {
    const items = (await listQueue()).filter((r) => !r.error).sort((a, b) => a.takenAt.localeCompare(b.takenAt));
    for (const r of items) {
      try {
        await sendClock(r);
        await removeFromQueue(r.id);
        sent = true;
      } catch (e) {
        if (e instanceof NetworkError) break; // still no signal; try again later
        await saveToQueue({ ...r, error: e instanceof Error ? e.message : "Couldn't be recorded" });
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
