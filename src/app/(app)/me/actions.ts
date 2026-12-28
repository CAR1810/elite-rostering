"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/auth";

export async function applyForShift(shiftId: string) {
  const me = await getMe();
  const supabase = await createClient();
  const { error } = await supabase.from("shift_applications")
    .upsert({ shift_id: shiftId, profile_id: me.id, status: "applied", applied_at: new Date().toISOString() }, { onConflict: "shift_id,profile_id" });
  if (error) throw new Error("This shift is no longer available.");
  revalidatePath("/me", "layout");
}

export async function withdraw(shiftId: string) {
  const me = await getMe();
  const supabase = await createClient();
  await supabase.from("shift_applications").update({ status: "withdrawn" }).eq("shift_id", shiftId).eq("profile_id", me.id).eq("status", "applied");
  revalidatePath("/me", "layout");
}

export async function setUnavailable(form: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const day = (form.get("day") ?? "").toString();
  if (!day) return;
  await supabase.from("availability").upsert({ profile_id: me.id, day, available: false, note: (form.get("note") ?? "").toString() || null });
  revalidatePath("/me", "layout");
}

export async function clearUnavailable(day: string) {
  const me = await getMe();
  const supabase = await createClient();
  await supabase.from("availability").delete().eq("profile_id", me.id).eq("day", day).is("holiday_id", null);
  revalidatePath("/me", "layout");
}

export async function respondToShift(shiftId: string, accept: boolean) {
  await getMe();
  const supabase = await createClient();
  const { error } = await supabase.rpc("respond_to_shift", { p_shift: shiftId, p_accept: accept });
  if (error) throw new Error(error.message);
  revalidatePath("/me", "layout");
}

export async function requestRelease(shiftId: string, form: FormData) {
  await getMe();
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_release", {
    p_shift: shiftId,
    p_reason: (form.get("reason") ?? "").toString(),
    p_note: (form.get("note") ?? "").toString(),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/me", "layout");
}

export async function confirmAttendance(shiftId: string, form: FormData) {
  await getMe();
  const supabase = await createClient();
  const reply = (form.get("reply") ?? "").toString();
  const { error } = await supabase.rpc("confirm_attendance", {
    p_shift: shiftId,
    p_reply: reply,
    p_late_mins: reply === "late" ? Number(form.get("late_mins") ?? 0) : null,
    p_note: (form.get("note") ?? "").toString(),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/me", "layout");
}
