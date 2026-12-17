"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe, requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";

const text = (form: FormData) => (form.get("body") ?? "").toString().trim();
const preview = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}...` : s);

/** Manager sends the same message to one or more staff (each gets it in their own conversation). */
async function sendFromOffice(profileIds: string[], body: string) {
  const me = await requireManager();
  if (!body || !profileIds.length) return 0;
  const supabase = await createClient();
  const { error } = await supabase.from("messages").insert(profileIds.map((p) => ({ profile_id: p, sender_id: me.id, body })));
  if (error) throw new Error(error.message);
  await sendPush(profileIds, `Message from ${me.first_name}`, preview(body), "/me/messages");
  return profileIds.length;
}

export async function reply(profileId: string, form: FormData) {
  await sendFromOffice([profileId], text(form));
  revalidatePath(`/messages/${profileId}`);
}

export async function sendNew(form: FormData) {
  await requireManager();
  const supabase = await createClient();
  let ids = form.getAll("profile_ids").map(String);
  if (form.get("to") === "all") {
    const { data } = await supabase.from("profiles").select("id").eq("active", true).eq("role", "officer");
    ids = (data ?? []).map((p) => p.id);
  }
  const n = await sendFromOffice(ids, text(form));
  revalidatePath("/messages");
  redirect(ids.length === 1 ? `/messages/${ids[0]}` : `/messages?sent=${n}`);
}

export async function messageShift(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { data } = await supabase.from("shift_applications").select("profile_id")
    .eq("shift_id", shiftId).eq("status", "confirmed").neq("response", "declined");
  const n = await sendFromOffice((data ?? []).map((a) => a.profile_id), text(form));
  redirect(`/shifts/${shiftId}?messaged=${n}`);
}

/** Officer writes to the office. All managers are notified. */
export async function sendToOffice(form: FormData) {
  const me = await getMe();
  const body = text(form);
  if (!body) return;
  const supabase = await createClient();
  const { error } = await supabase.from("messages").insert({ profile_id: me.id, sender_id: me.id, body });
  if (error) throw new Error(error.message);
  // For officers the push function always sends to the managers, whatever ids are passed.
  let notify = [me.id];
  if (me.role !== "officer") {
    const { data } = await supabase.from("profiles").select("id").eq("active", true).in("role", ["admin", "manager"]).neq("id", me.id);
    notify = (data ?? []).map((p) => p.id);
  }
  await sendPush(notify, `Message from ${me.first_name} ${me.last_name}`, preview(body), `/messages/${me.id}`);
  revalidatePath("/me/messages");
}
