"use client";

// Incident reports that couldn't be sent, kept on the phone and sent when there's signal.
// They can name members of the public: only the officer who wrote one sees or sends it, and it's deleted once sent.
import { createClient } from "@/lib/supabase/client";
import { looksLikeNetwork, NetworkError, QUEUE_EVENT, tx, withTimeout } from "@/lib/clockQueue";

export type IncidentRecord = {
  id: string;
  profileId: string;
  fields: [string, string][]; // the form as filled in
  photos: { path: string; blob: Blob }[]; // photos not uploaded yet
  savedAt: number;
  error?: string; // set when the server refused it (not a signal problem)
};

// A database of its own: adding a store to the clock-in one needs an upgrade that an older open tab would block
const DB = "elite-incidents";
const STORE = "incidents";
const changed = () => window.dispatchEvent(new Event(QUEUE_EVENT));

export async function listIncidents(profileId: string): Promise<IncidentRecord[]> {
  try {
    const all = (await tx("readonly", (s) => s.getAll(), DB, STORE)) as IncidentRecord[];
    // Someone else's report left on a shared phone: too old to send after 14 days, so don't keep it
    for (const r of all) if (r.profileId !== profileId && r.savedAt < Date.now() - 14 * 864e5) await tx("readwrite", (s) => s.delete(r.id), DB, STORE);
    return all.filter((r) => r.profileId === profileId);
  } catch { return []; }
}
export async function saveIncident(r: IncidentRecord) { await tx("readwrite", (s) => s.put(r), DB, STORE); changed(); }
export async function removeIncident(id: string) { await tx("readwrite", (s) => s.delete(id), DB, STORE); changed(); }

/** Upload any waiting photos and send the report. Throws NetworkError if it should be tried again later. */
export async function sendIncident(r: IncidentRecord): Promise<void> {
  if (!navigator.onLine) throw new NetworkError("offline");
  try {
    if (r.photos.length) {
      const supabase = createClient();
      const { data: { session } } = await withTimeout(supabase.auth.getSession());
      if (!session) throw new NetworkError("signed out");
      for (const p of r.photos) {
        const { error } = await withTimeout(supabase.storage.from("staff-documents").upload(p.path, p.blob, {
          contentType: p.path.endsWith(".pdf") ? "application/pdf" : "image/jpeg",
        }));
        // "already exists" means an earlier attempt uploaded it before the signal dropped
        if (error && !/exist|duplicate/i.test(error.message)) {
          throw looksLikeNetwork(error.message) ? new NetworkError(error.message) : new Error("A photo couldn't be sent.");
        }
      }
    }
    const body = new FormData();
    body.set("id", r.id);
    body.set("reporter_id", r.profileId);
    for (const [k, v] of r.fields) body.append(k, v);
    const res = await withTimeout(fetch("/api/incident", { method: "POST", body }));
    if (res.status === 422) throw new Error((await res.json()).error);
    // Redirected = signed out. Anything else unexpected is worth another try later.
    if (!res.ok || res.redirected) throw new NetworkError(`status ${res.status}`);
  } catch (e) {
    if (e instanceof TypeError) throw new NetworkError(String(e));
    throw e;
  }
}

let flushing = false;
/** Try to send everything waiting. Returns true if anything was sent. */
export async function flushIncidents(profileId: string): Promise<boolean> {
  if (flushing || !navigator.onLine) return false;
  flushing = true;
  let sent = false;
  try {
    for (const r of (await listIncidents(profileId)).filter((x) => !x.error)) {
      try {
        await sendIncident(r);
        await removeIncident(r.id);
        sent = true;
      } catch (e) {
        if (e instanceof NetworkError) continue; // stays saved; try again later
        await saveIncident({ ...r, error: e instanceof Error ? e.message : "It couldn't be sent." });
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
