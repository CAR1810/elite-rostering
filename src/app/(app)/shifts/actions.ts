"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireManager } from "@/lib/auth";
import { sendPush } from "@/lib/push";
import { addDays, fmtDay, fmtTime, londonToUtc } from "@/lib/time";

const str = (f: FormData, k: string) => {
  const v = (f.get(k) ?? "").toString().trim();
  return v === "" ? null : v;
};

/** Create one shift, or the same shift on several days. Overnight shifts end the next day. */
export async function createShifts(form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const date = str(form, "date")!;
  const start = str(form, "start")!;
  const end = str(form, "end")!;
  const repeatDays = Math.max(1, Math.min(31, Number(str(form, "repeat_days") ?? 1)));
  const rows = [];
  for (let i = 0; i < repeatDays; i++) {
    const day = addDays(date, i);
    const startsAt = londonToUtc(day, start);
    let endsAt = londonToUtc(day, end);
    if (endsAt <= startsAt) endsAt = londonToUtc(addDays(day, 1), end);
    rows.push({
      site_id: str(form, "site_id"),
      position_id: str(form, "position_id"),
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      officers_needed: Number(str(form, "officers_needed") ?? 1),
      hourly_rate: str(form, "hourly_rate"),
      notes: str(form, "notes"),
      created_by: me.id,
    });
  }
  const { error } = await supabase.from("shifts").insert(rows);
  if (error) throw new Error(error.message);
  revalidatePath("/shifts");
  redirect(`/shifts?week=${str(form, "week") ?? ""}`);
}

/** Copy every non-cancelled shift from the previous week into this week. */
export async function copyLastWeek(week: string) {
  const me = await requireManager();
  const supabase = await createClient();
  const from = londonToUtc(addDays(week, -7), "00:00").toISOString();
  const to = londonToUtc(week, "00:00").toISOString();
  const { data } = await supabase.from("shifts").select("*").gte("starts_at", from).lt("starts_at", to).neq("status", "cancelled");
  const week7 = 7 * 864e5;
  const rows = (data ?? []).map((s) => ({
    site_id: s.site_id, position_id: s.position_id, officers_needed: s.officers_needed,
    hourly_rate: s.hourly_rate, notes: s.notes, created_by: me.id,
    starts_at: new Date(Date.parse(s.starts_at) + week7).toISOString(),
    ends_at: new Date(Date.parse(s.ends_at) + week7).toISOString(),
  }));
  if (rows.length) {
    const { error } = await supabase.from("shifts").insert(rows);
    if (error) throw new Error(error.message);
  }
  revalidatePath("/shifts");
}

async function shiftSummary(shiftId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("shifts").select("starts_at, ends_at, hourly_rate, sites(name), positions(name)").eq("id", shiftId).single();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d: any = data;
  return `${d.positions?.name} at ${d.sites?.name}, ${fmtDay(d.starts_at)} ${fmtTime(d.starts_at)}–${fmtTime(d.ends_at)}${d.hourly_rate ? `, £${Number(d.hourly_rate).toFixed(2)}/hr` : ""}`;
}

/** Offer a shift to the chosen officers and push it to their phones. */
export async function sendOffers(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const ids = form.getAll("profile_ids").map(String);
  if (ids.length === 0) throw new Error("Choose at least one officer");
  const { error } = await supabase.from("shift_offers").upsert(ids.map((profile_id) => ({ shift_id: shiftId, profile_id })), { onConflict: "shift_id,profile_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  const result = await sendPush(ids, "New shift available", await shiftSummary(shiftId), "/me");
  revalidatePath(`/shifts/${shiftId}`);
  redirect(`/shifts/${shiftId}?pushed=${result.sent}&offered=${ids.length}`);
}

export async function decide(shiftId: string, profileId: string, status: "confirmed" | "declined") {
  const me = await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("shift_applications")
    .update({ status, decided_at: new Date().toISOString(), decided_by: me.id })
    .eq("shift_id", shiftId).eq("profile_id", profileId);
  if (error) throw new Error(error.message);
  const summary = await shiftSummary(shiftId);
  await sendPush([profileId], status === "confirmed" ? "Shift confirmed" : "Shift not confirmed",
    status === "confirmed" ? `You're booked: ${summary}` : `Sorry, this shift has been filled: ${summary}`, "/me");
  revalidatePath(`/shifts/${shiftId}`);
}

export async function cancelShift(shiftId: string) {
  await requireManager();
  const supabase = await createClient();
  const { data: apps } = await supabase.from("shift_applications").select("profile_id").eq("shift_id", shiftId).eq("status", "confirmed");
  const summary = await shiftSummary(shiftId);
  const { error } = await supabase.from("shifts").update({ status: "cancelled" }).eq("id", shiftId);
  if (error) throw new Error(error.message);
  await sendPush((apps ?? []).map((a) => a.profile_id), "Shift cancelled", summary, "/me");
  revalidatePath("/shifts");
  revalidatePath(`/shifts/${shiftId}`);
}

/** Send an announcement to every officer with notifications on. */
export async function announce(form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id").eq("active", true);
  const message = str(form, "message");
  if (!message) return;
  await sendPush((data ?? []).map((p) => p.id), "Elite Support Services", message, "/me");
  revalidatePath("/shifts");
}
