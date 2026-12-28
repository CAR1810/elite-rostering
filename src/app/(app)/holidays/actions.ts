"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";
import { datesOf, hrs } from "@/lib/holidays";

const str = (f: FormData, k: string) => (f.get(k) ?? "").toString().trim() || null;

/** Back to the page the form was on, with any error shown there. */
function done(path: string, error?: { message: string } | null): never {
  revalidatePath("/holidays", "layout");
  revalidatePath("/dashboard");
  redirect(error ? `${path}?${new URLSearchParams({ error: error.message })}` : path);
}

/** Tell them in their conversation with the office as well as by push, so there's a record of the answer. */
async function tell(profileId: string, senderId: string, title: string, body: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("messages").insert({ profile_id: profileId, sender_id: senderId, body });
  if (error) console.error("holiday message", error.message);
  await sendPush([profileId], title, body, "/me/holidays");
}

async function load(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("holiday_requests").select("profile_id, from_date, to_date, status").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
}

export async function decideHoliday(id: string, approve: boolean, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const r = await load(id);
  const hours = str(form, "hours"), reason = str(form, "reason");
  const { data: released, error } = await supabase.rpc("decide_holiday", { p_id: id, p_approve: approve, p_hours: hours, p_reason: reason });
  if (error) done("/holidays", error);
  await tell(r.profile_id, me.id, approve ? "Holiday approved" : "Holiday not approved", approve
    ? `Your time off is approved: ${datesOf(r)}, ${Number(hours) > 0 ? `using ${hrs(Number(hours))} of paid holiday` : "unpaid"}.${released ? ` You've been taken off ${released} ${released === 1 ? "shift" : "shifts"} on those days.` : ""}`
    : `Sorry, your time off for ${datesOf(r)} can't be approved: ${reason}. Please ask for other dates.`);
  done("/holidays");
}

export async function cancelHoliday(id: string) {
  const me = await requireManager();
  const supabase = await createClient();
  const r = await load(id);
  const { error } = await supabase.rpc("cancel_holiday", { p_id: id });
  if (error) done(`/holidays/${r.profile_id}`, error);
  await tell(r.profile_id, me.id, "Holiday cancelled", `The office has cancelled your time off for ${datesOf(r)}. Message us if you weren't expecting this.`);
  done(`/holidays/${r.profile_id}`);
}

/** Record time off for someone, such as a request by phone. It still needs approving. */
export async function addHoliday(profileId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_holiday", { p_from: str(form, "from"), p_to: str(form, "to"), p_hours: str(form, "hours"), p_note: str(form, "note"), p_profile: profileId });
  if (error) done(`/holidays/${profileId}`, error);
  done("/holidays");
}

export async function saveSettings(form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("holiday_settings").upsert({ id: true, leave_year_month: Number(str(form, "leave_year_month")), default_basis: str(form, "default_basis") });
  done("/holidays", error);
}

export async function saveTerms(profileId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const basis = str(form, "basis"), hours = str(form, "hours_per_year");
  if (basis === "fixed" && !hours) done(`/holidays/${profileId}`, { message: "Enter their holiday hours for a full year" });
  const { error } = basis
    ? await supabase.from("holiday_terms").upsert({ profile_id: profileId, basis, hours_per_year: basis === "fixed" ? hours : null })
    : await supabase.from("holiday_terms").delete().eq("profile_id", profileId);
  done(`/holidays/${profileId}`, error);
}

export async function addAdjustment(profileId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const hours = Number(str(form, "hours"));
  if (!hours) done(`/holidays/${profileId}`, { message: "Enter the hours to add or take off" });
  const { error } = await supabase.from("holiday_adjustments").insert({
    profile_id: profileId, day: str(form, "day"), hours: form.get("sign") === "-" ? -Math.abs(hours) : Math.abs(hours),
    reason: [str(form, "reason"), str(form, "detail")].filter(Boolean).join(": "),
  });
  done(`/holidays/${profileId}`, error);
}
