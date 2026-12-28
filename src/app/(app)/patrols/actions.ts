"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** 0 turns patrols off for this shift only. */
export async function setShiftPatrol(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("shifts").update({ patrol_every_mins: Number(form.get("patrol_every_mins")) }).eq("id", shiftId);
  if (error) throw new Error(error.message);
  revalidatePath(`/shifts/${shiftId}`);
}

const sitePath = (clientId: string, siteId: string) => `/clients/${clientId}/sites/${siteId}`;

/** The site's usual patrol, also applied to its shifts already posted (database trigger). */
export async function setSitePatrol(clientId: string, siteId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("sites").update({ patrol_every_mins: Number(form.get("patrol_every_mins")) || null }).eq("id", siteId);
  if (error) throw new Error(error.message);
  revalidatePath(sitePath(clientId, siteId));
}

/** Add checkpoints, one per line. */
export async function addCheckpoints(clientId: string, siteId: string, form: FormData) {
  await requireManager();
  const names = String(form.get("names") ?? "").split("\n").map((n) => n.trim().slice(0, 80)).filter(Boolean);
  if (!names.length) return;
  const supabase = await createClient();
  const { error } = await supabase.from("site_checkpoints").insert(names.map((name) => ({ site_id: siteId, name })));
  if (error) throw new Error(error.message);
  revalidatePath(sitePath(clientId, siteId));
}

export async function renameCheckpoint(clientId: string, siteId: string, id: string, form: FormData) {
  await requireManager();
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return;
  const supabase = await createClient();
  const { error } = await supabase.from("site_checkpoints").update({ name }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(sitePath(clientId, siteId));
}

/** Stops expecting the checkpoint. Its past visits stay on record. */
export async function removeCheckpoint(clientId: string, siteId: string, id: string) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("site_checkpoints").update({ archived_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(sitePath(clientId, siteId));
}
