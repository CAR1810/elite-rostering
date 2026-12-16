"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { londonDate, londonToUtc, addDays } from "@/lib/time";

const key = (v: string) => { const [shift_id, profile_id] = v.split(":"); return { shift_id, profile_id }; };

/** Approve the ticked shifts (only ones with both a clock-in and clock-out). */
export async function approve(form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const now = new Date().toISOString();
  for (const v of form.getAll("rows").map(String)) {
    const { shift_id, profile_id } = key(v);
    await supabase.from("attendance").update({ approved_at: now, approved_by: me.id })
      .eq("shift_id", shift_id).eq("profile_id", profile_id);
  }
  revalidatePath("/timesheets");
}

export async function unapprove(v: string) {
  await requireManager();
  const supabase = await createClient();
  const { shift_id, profile_id } = key(v);
  await supabase.from("attendance").update({ approved_at: null, approved_by: null }).eq("shift_id", shift_id).eq("profile_id", profile_id);
  revalidatePath("/timesheets");
}

/** Correct clock times (e.g. missed clock-out) and record an unpaid break. */
export async function adjust(v: string, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const { shift_id, profile_id } = key(v);
  const { data: shift } = await supabase.from("shifts").select("starts_at").eq("id", shift_id).single();
  const day = londonDate(shift!.starts_at);
  const inT = String(form.get("in") ?? ""), outT = String(form.get("out") ?? "");
  const inAt = inT ? londonToUtc(day, inT) : null;
  let outAt = outT ? londonToUtc(day, outT) : null;
  if (inAt && outAt && outAt <= inAt) outAt = londonToUtc(addDays(day, 1), outT); // finished after midnight
  const reason = String(form.get("reason") ?? "").trim();
  if (!reason) throw new Error("Please give a reason for the change.");
  const { error } = await supabase.from("attendance").upsert({
    shift_id, profile_id,
    adjusted_in_at: inAt?.toISOString() ?? null,
    adjusted_out_at: outAt?.toISOString() ?? null,
    break_minutes: Math.max(0, Number(form.get("break") ?? 0) || 0),
    adjust_reason: reason, adjusted_by: me.id,
  }, { onConflict: "shift_id,profile_id" });
  if (error) throw new Error(error.message);
  revalidatePath("/timesheets");
}
