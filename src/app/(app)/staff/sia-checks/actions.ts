"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/auth";
import { sendPush } from "@/lib/push";
import { SIA_PROBLEM } from "@/lib/sia";
import { createClient } from "@/lib/supabase/server";
import { londonDate } from "@/lib/time";

/** The ticked licences were seen as active on the SIA register today. */
export async function markActive(form: FormData) {
  const me = await requireManager();
  const ids = form.getAll("ids").map(String);
  if (!ids.length) return;
  const supabase = await createClient();
  // Skips any that another manager has just recorded a problem with
  const { error } = await supabase.from("sia_licences")
    .update({ verified_on: londonDate(new Date()), verified_by: me.id }).in("id", ids).is("problem", null);
  if (error) throw new Error(error.message);
  revalidatePath("/staff/sia-checks");
}

/** The SIA register no longer shows this licence as active: stop new bookings and tell every manager. */
export async function recordProblem(licenceId: string, form: FormData) {
  await requireManager();
  const problem = String(form.get("problem") ?? "");
  if (!(problem in SIA_PROBLEM)) throw new Error("Choose what the SIA register shows");
  const supabase = await createClient();
  const { data, error } = await supabase.from("sia_licences")
    .update({ problem, problem_at: new Date().toISOString(), verified_on: null, verified_by: null }).eq("id", licenceId)
    .select("licence_type, profiles!sia_licences_profile_id_fkey(first_name, last_name)").single();
  if (error) throw new Error(error.message);
  const p = data.profiles as unknown as { first_name: string; last_name: string };
  const { data: managers } = await supabase.from("profiles").select("id").eq("active", true).in("role", ["admin", "manager"]);
  await sendPush((managers ?? []).map((m) => m.id), "URGENT: SIA licence problem",
    `${p.first_name} ${p.last_name}'s ${data.licence_type} licence: ${SIA_PROBLEM[problem].toLowerCase()}. Check their booked shifts.`, "/staff/sia-checks");
  revalidatePath("/staff/sia-checks");
}
