"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireManager } from "@/lib/auth";
import { sendPush } from "@/lib/push";
import { addDays, fmtDay, fmtTime, londonToUtc } from "@/lib/time";
import { uniformFromForm } from "@/lib/uniform";

const str = (f: FormData, k: string) => {
  const v = (f.get(k) ?? "").toString().trim();
  return v === "" ? null : v;
};

/** Create shifts: one or more start times (each with its own role and staff count), optionally
 *  repeated over several days. Several start times are grouped as one event. Overnight shifts end the next day. */
export async function createShifts(form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const date = str(form, "date")!;
  const repeatDays = Math.max(1, Math.min(31, Number(str(form, "repeat_days") ?? 1)));
  const positions = form.getAll("slot_position").map(String);
  const counts = form.getAll("slot_count").map(Number);
  const starts = form.getAll("slot_start").map(String);
  const ends = form.getAll("slot_end").map(String);
  const eventName = str(form, "event_name");
  const grouped = positions.length > 1 || Boolean(eventName);
  const rows = [];
  for (let i = 0; i < repeatDays; i++) {
    const day = addDays(date, i);
    const eventId = grouped ? crypto.randomUUID() : null;
    for (let j = 0; j < positions.length; j++) {
      const startsAt = londonToUtc(day, starts[j]);
      let endsAt = londonToUtc(day, ends[j]);
      if (endsAt <= startsAt) endsAt = londonToUtc(addDays(day, 1), ends[j]);
      rows.push({
        site_id: str(form, "site_id"),
        position_id: positions[j],
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        officers_needed: Math.max(1, counts[j] || 1),
        hourly_rate: str(form, "hourly_rate"),
        notes: str(form, "notes"),
        event_id: eventId,
        event_name: eventName,
        uniform: form.get("uniform_custom") === "on" ? uniformFromForm(form) : null,
        created_by: me.id,
      });
    }
  }
  const { data: made, error } = await supabase.from("shifts").insert(rows).select("id");
  if (error) throw new Error(error.message);
  const charge = str(form, "charge_rate");
  if (charge && made?.length) {
    await supabase.from("shift_charges").upsert(made.map((m) => ({ shift_id: m.id, charge_rate: charge })));
  }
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
  const newEventIds = new Map<string, string>();
  for (const s of data ?? []) if (s.event_id && !newEventIds.has(s.event_id)) newEventIds.set(s.event_id, crypto.randomUUID());
  const rows = (data ?? []).map((s) => ({
    site_id: s.site_id, position_id: s.position_id, officers_needed: s.officers_needed,
    hourly_rate: s.hourly_rate, notes: s.notes, created_by: me.id, event_name: s.event_name, uniform: s.uniform,
    event_id: s.event_id ? newEventIds.get(s.event_id) ?? null : null,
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

/** Offer a shift to the chosen officers and push it to their phones. Staff who don't meet the rules
 *  can only be offered with a manager's override and reason, which is kept on the offer. */
export async function sendOffers(shiftId: string, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const ids = form.getAll("profile_ids").map(String);
  if (ids.length === 0) throw new Error("Choose at least one officer");
  const { data: cands, error: cErr } = await supabase.rpc("offer_candidates", { p_shift: shiftId });
  if (cErr) throw new Error(cErr.message);
  const byId = new Map(((cands ?? []) as { profile_id: string; first_name: string; last_name: string; distance_miles: number | null; issues: string[] }[]).map((c) => [c.profile_id, c]));
  const reason = str(form, "override_reason");
  const needOverride = ids.filter((id) => (byId.get(id)?.issues ?? []).length);
  if (needOverride.length && (form.get("override") !== "on" || !reason)) {
    const names = needOverride.map((id) => `${byId.get(id)?.first_name} ${byId.get(id)?.last_name}`).join(", ");
    redirect(`/shifts/${shiftId}?offer_error=${encodeURIComponent(`${names} don't meet the rules. Tick override and give a reason to offer to them.`)}`);
  }
  const rows = ids.map((profile_id) => {
    const c = byId.get(profile_id);
    return {
      shift_id: shiftId, profile_id, offered_by: me.id, distance_miles: c?.distance_miles ?? null,
      override_reason: c?.issues.length ? `${reason} [Overrode: ${c.issues.join("; ")}]` : null,
    };
  });
  const { error } = await supabase.from("shift_offers").upsert(rows, { onConflict: "shift_id,profile_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  const result = await sendPush(ids, "New shift available",
    `${await shiftSummary(shiftId)}. Apply in the app. Not guaranteed until the office confirms you.`, "/me/shifts");
  revalidatePath(`/shifts/${shiftId}`);
  redirect(`/shifts/${shiftId}?pushed=${result.sent}&offered=${ids.length}`);
}

/** Once a shift has all the staff it needs, tell everyone else who applied or was offered it that it's been filled
 *  (push + a message in their conversation with the office). Applicants are marked as not chosen. */
async function standDownIfFilled(shiftId: string, managerId: string) {
  const supabase = await createClient();
  const { data: shift } = await supabase.from("shifts").select("status").eq("id", shiftId).single();
  if (shift?.status !== "filled") return 0;
  const [{ data: apps }, { data: offers }] = await Promise.all([
    supabase.from("shift_applications").select("profile_id, status").eq("shift_id", shiftId),
    supabase.from("shift_offers").select("profile_id").eq("shift_id", shiftId),
  ]);
  const waiting = (apps ?? []).filter((a) => a.status === "applied").map((a) => a.profile_id);
  // Offered but never applied: they get the stand-down too, so they know not to keep it free
  const hasApp = new Set((apps ?? []).map((a) => a.profile_id));
  const neverApplied = (offers ?? []).map((o) => o.profile_id).filter((id) => !hasApp.has(id));
  const ids = [...waiting, ...neverApplied];
  if (!ids.length) return 0;
  if (waiting.length) {
    await supabase.from("shift_applications").update({ status: "declined", decided_at: new Date().toISOString(), decided_by: managerId })
      .eq("shift_id", shiftId).eq("status", "applied");
  }
  const summary = await shiftSummary(shiftId);
  const body = `Stand down: this shift has now been filled, ${summary}. You're not needed for it. Keep an eye out for more offers.`;
  await supabase.from("messages").insert(ids.map((profile_id) => ({ profile_id, sender_id: managerId, body })));
  await sendPush(ids, "Shift filled: stand down", `${summary} has been filled. You're not needed for this one.`, "/me/messages");
  return ids.length;
}

export async function decide(shiftId: string, profileId: string, status: "confirmed" | "declined") {
  const me = await requireManager();
  const supabase = await createClient();
  // Confirming someone who was offered the shift with an override: keep the manager's reason on the booking
  const { data: offer } = status === "confirmed"
    ? await supabase.from("shift_offers").select("override_reason").eq("shift_id", shiftId).eq("profile_id", profileId).maybeSingle()
    : { data: null };
  const { error } = await supabase.from("shift_applications")
    .update({ status, decided_at: new Date().toISOString(), decided_by: me.id, ...(status === "confirmed" ? { response: "accepted" } : {}),
      ...(offer?.override_reason ? { override_reason: offer.override_reason } : {}) })
    .eq("shift_id", shiftId).eq("profile_id", profileId);
  if (error) throw new Error(error.message);
  const summary = await shiftSummary(shiftId);
  await sendPush([profileId], status === "confirmed" ? "Shift confirmed" : "Shift not confirmed",
    status === "confirmed" ? `You're booked: ${summary}` : `Sorry, you haven't been chosen for this shift: ${summary}`, "/me");
  if (status === "confirmed") await standDownIfFilled(shiftId, me.id);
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

/** Book a staff member straight onto a shift. If they don't meet the rules, a manager's override and reason are required. */
export async function assignStaff(shiftId: string, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const profileId = str(form, "profile_id");
  if (!profileId) redirect(`/shifts/${shiftId}?assign=${encodeURIComponent("Choose a staff member")}`);
  const { data: issues } = await supabase.rpc("eligibility_issues", { p_shift: shiftId, p_profile: profileId });
  const problems = (issues ?? []) as string[];
  const override = form.get("override") === "on";
  const reason = str(form, "override_reason");
  if (problems.length && (!override || !reason)) {
    const q = new URLSearchParams({ assign: `Can't assign without an override: ${problems.join("; ")}. Tick override and add a comment.`, pick: profileId! });
    redirect(`/shifts/${shiftId}?${q}`);
  }
  const { error } = await supabase.from("shift_applications").upsert({
    shift_id: shiftId, profile_id: profileId, status: "confirmed",
    decided_at: new Date().toISOString(), decided_by: me.id, assigned_manually: true,
    override_reason: problems.length ? `${reason} [Overrode: ${problems.join("; ")}]` : reason,
    response: "pending", responded_at: null, release_reason: null, release_note: null, release_requested_at: null,
    last_chased_at: null, chase_count: 0,
  }, { onConflict: "shift_id,profile_id" });
  if (error) throw new Error(error.message);
  await supabase.from("shift_offers").upsert({ shift_id: shiftId, profile_id: profileId }, { onConflict: "shift_id,profile_id", ignoreDuplicates: true });
  await sendPush([profileId!], "You've been booked on a shift", await shiftSummary(shiftId), "/me");
  await standDownIfFilled(shiftId, me.id);
  revalidatePath(`/shifts/${shiftId}`);
  redirect(`/shifts/${shiftId}?assign=assigned`);
}

/** Remind an officer who hasn't accepted or declined a shift they were booked on.
 *  Sends a push notification and leaves a message in their conversation with the office. */
export async function chaseStaff(shiftId: string, profileId: string) {
  const me = await requireManager();
  const supabase = await createClient();
  const { data: app } = await supabase.from("shift_applications").select("status, response, release_requested_at, chase_count")
    .eq("shift_id", shiftId).eq("profile_id", profileId).maybeSingle();
  if (!app || app.status !== "confirmed" || app.response !== "pending" || app.release_requested_at) {
    revalidatePath(`/shifts/${shiftId}`);
    return;
  }
  const summary = await shiftSummary(shiftId);
  const body = `Reminder: please accept or decline your shift, ${summary}. Open the app and tap Accept or Decline on the shift.`;
  const { error } = await supabase.from("messages").insert({ profile_id: profileId, sender_id: me.id, body });
  if (error) throw new Error(error.message);
  await supabase.from("shift_applications").update({ last_chased_at: new Date().toISOString(), chase_count: (app.chase_count ?? 0) + 1 })
    .eq("shift_id", shiftId).eq("profile_id", profileId);
  await sendPush([profileId], "Please confirm your shift", `Accept or decline: ${summary}`, "/me");
  revalidatePath(`/shifts/${shiftId}`);
  revalidatePath("/shifts");
  revalidatePath("/dashboard");
}

export async function decideRelease(shiftId: string, profileId: string, approve: boolean) {
  const me = await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("shift_applications")
    .update(approve
      ? { status: "withdrawn", decided_at: new Date().toISOString(), decided_by: me.id }
      : { release_reason: null, release_note: null, release_requested_at: null })
    .eq("shift_id", shiftId).eq("profile_id", profileId);
  if (error) throw new Error(error.message);
  await sendPush([profileId], approve ? "Release approved" : "Release not approved",
    approve ? `You've been released from: ${await shiftSummary(shiftId)}` : `Please still attend: ${await shiftSummary(shiftId)}. Call the office if there's a problem.`, "/me");
  revalidatePath(`/shifts/${shiftId}`);
  revalidatePath("/dashboard");
}

/** Change one shift's charge and pay rates. */
export async function setShiftRates(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const pay = str(form, "hourly_rate"), charge = str(form, "charge_rate");
  const { error } = await supabase.from("shifts").update({ hourly_rate: pay }).eq("id", shiftId);
  if (error) throw new Error(error.message);
  const { error: e2 } = await supabase.from("shift_charges").upsert({ shift_id: shiftId, charge_rate: charge });
  if (e2) throw new Error(e2.message);
  revalidatePath(`/shifts/${shiftId}`);
}

export async function setShiftUniform(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("shifts").update({ uniform: uniformFromForm(form) }).eq("id", shiftId);
  if (error) throw new Error(error.message);
  revalidatePath(`/shifts/${shiftId}`);
}
