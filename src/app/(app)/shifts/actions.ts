"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireManager } from "@/lib/auth";
import { sendPush } from "@/lib/push";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc } from "@/lib/time";
import { uniformFromForm } from "@/lib/uniform";
import { jobTypeFromForm } from "@/lib/jobType";
import { isStaying } from "@/lib/replies";
import { REMOVAL_LABEL } from "@/lib/removal";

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
  const jobType = jobTypeFromForm(form);
  if (!jobType) throw new Error("Choose the job type");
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
        job_type: jobType,
        uniform: form.get("uniform_custom") === "on" ? uniformFromForm(form) : null,
        created_by: me.id,
      });
    }
  }
  const { data: made, error } = await supabase.from("shifts").insert(rows).select("id, created_at");
  if (error) throw new Error(error.message);
  const charge = str(form, "charge_rate");
  if (charge && made?.length) {
    await supabase.from("shift_charges").upsert(made.map((m) => ({ shift_id: m.id, charge_rate: charge })));
  }
  revalidatePath("/shifts");
  // Shifts posted together share one created_at, which is how the offer page finds them
  redirect(`/shifts?${new URLSearchParams({ week: str(form, "week") ?? "", posted: made[0].created_at, count: String(made.length) })}`);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShiftRow = any;

/** A copy of a shift on another date, at the same UK times. */
function copyOf(s: ShiftRow, date: string, createdBy: string) {
  const endOffset = Math.round((Date.parse(londonDate(s.ends_at)) - Date.parse(londonDate(s.starts_at))) / 864e5);
  return {
    site_id: s.site_id, position_id: s.position_id, officers_needed: s.officers_needed,
    hourly_rate: s.hourly_rate, notes: s.notes, uniform: s.uniform, event_name: s.event_name, job_type: s.job_type, patrol_every_mins: s.patrol_every_mins, check_call_mins: s.check_call_mins, created_by: createdBy,
    starts_at: londonToUtc(date, fmtTime(s.starts_at)).toISOString(),
    ends_at: londonToUtc(addDays(date, endOffset), fmtTime(s.ends_at)).toISOString(),
  };
}

type CopiedBooking = { shift_id: string; profile_id: string; name: string; issues: string[] };

export type CopyWeekResult = {
  error?: string;
  warning?: string;
  copied?: number;
  booked?: number;
  leftOff?: { shiftId: string; profileId: string; name: string; shift: string; why: string }[];
} | null;

/** Copy every non-cancelled shift from the previous week into this week, leaving out any that would already have started.
 *  Booked staff only come across if asked for, and only onto shifts where they meet the usual rules. */
export async function copyLastWeek(week: string, _prev: CopyWeekResult, form: FormData): Promise<CopyWeekResult> {
  const me = await requireManager();
  const staff = str(form, "staff");
  if (staff !== "keep" && staff !== "open") return { error: "Choose whether to bring the staff across." };
  const supabase = await createClient();
  const from = londonToUtc(addDays(week, -7), "00:00").toISOString();
  const to = londonToUtc(week, "00:00").toISOString();
  const { data, error: sErr } = await supabase.from("shifts").select("*, sites(name), positions(name), shift_charges(charge_rate)")
    .gte("starts_at", from).lt("starts_at", to).neq("status", "cancelled").order("starts_at");
  if (sErr) return { error: `Nothing was copied: ${sErr.message}` };
  const newEventIds = new Map<string, string>();
  for (const s of data) if (s.event_id && !newEventIds.has(s.event_id)) newEventIds.set(s.event_id, crypto.randomUUID());
  const copies = data.map((s: ShiftRow) => ({
    source: s,
    row: { ...copyOf(s, addDays(londonDate(s.starts_at), 7), me.id), id: crypto.randomUUID() as string, event_id: s.event_id ? newEventIds.get(s.event_id)! : null },
  })).filter((c) => Date.parse(c.row.starts_at) > Date.now());
  if (!copies.length) return { error: "There are no shifts from last week left to copy into this week." };

  const { error } = await supabase.from("shifts").insert(copies.map((c) => c.row));
  if (error) return { error: `Nothing was copied: ${error.message}` };
  revalidatePath("/shifts");
  revalidatePath("/shifts/calendar");

  const warnings: string[] = [];
  const charges = copies.filter((c) => c.source.shift_charges?.charge_rate != null).map((c) => ({ shift_id: c.row.id, charge_rate: c.source.shift_charges.charge_rate }));
  if (charges.length) {
    const { error: cErr } = await supabase.from("shift_charges").upsert(charges);
    if (cErr) warnings.push("Last week's charge rates couldn't be copied, so the sites' usual rates are used.");
  }
  if (staff === "open") return { copied: copies.length, booked: 0, leftOff: [], warning: warnings.join(" ") };

  const { data: booking, error: bErr } = await supabase.rpc("copy_bookings", { p_from: copies.map((c) => c.source.id), p_to: copies.map((c) => c.row.id) });
  if (bErr) {
    console.error("copyLastWeek bookings", bErr.message);
    warnings.push("The staff couldn't be brought across, so nobody is booked on the copied shifts yet. Don't copy again, or you'll have every shift twice.");
    return { copied: copies.length, booked: 0, leftOff: [], warning: warnings.join(" ") };
  }
  const results = booking as CopiedBooking[];
  const booked = results.filter((r) => !r.issues.length);
  // One notification each, however many shifts they have
  await sendPush([...new Set(booked.map((r) => r.profile_id))], `You've been booked for the week of ${fmtDay(week)}`,
    "Open the app to see your shifts, then accept or decline each one.", "/me");
  const byId = new Map(copies.map((c) => [c.row.id, c]));
  return {
    copied: copies.length, booked: booked.length, warning: warnings.join(" "),
    leftOff: results.filter((r) => r.issues.length).map((r) => {
      const { source, row } = byId.get(r.shift_id)!;
      return { shiftId: r.shift_id, profileId: r.profile_id, name: r.name, why: r.issues.join("; "),
        shift: `${fmtDay(row.starts_at)} ${fmtTime(row.starts_at)}–${fmtTime(row.ends_at)}, ${source.sites?.name}` };
    }),
  };
}

export type CopyResult = {
  error?: string;
  shifts?: { id: string; date: string; booked: string[]; leftOff: { name: string; why: string }[] }[];
} | null;

/** Copy one shift onto other dates at the same UK times. Booked staff are only carried over if asked for,
 *  and only onto dates where they meet the usual rules; the rest are reported back and left unbooked. */
export async function copyShift(shiftId: string, _prev: CopyResult, form: FormData): Promise<CopyResult> {
  const me = await requireManager();
  const supabase = await createClient();
  const dates = [...new Set(form.getAll("dates").map(String))].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const staff = str(form, "staff");
  if (!dates.length) return { error: "Choose at least one date." };
  if (dates.length > 31) return { error: "Choose up to 31 dates at a time." };
  if (staff !== "keep" && staff !== "open") return { error: "Choose whether to keep the same staff." };

  const { data: s } = await supabase.from("shifts")
    .select("*, shift_applications(profile_id, status, response, release_requested_at, profiles!shift_applications_profile_id_fkey(first_name, last_name))")
    .eq("id", shiftId).maybeSingle();
  if (!s) return { error: "This shift no longer exists." };
  const rows = dates.map((d) => copyOf(s, d, me.id));
  if (rows.some((r) => Date.parse(r.starts_at) <= Date.now())) return { error: "One of those dates has already started. Choose later dates." };

  const { data: charge } = await supabase.from("shift_charges").select("charge_rate").eq("shift_id", shiftId).maybeSingle();
  const { data: made, error } = await supabase.from("shifts").insert(rows).select("id, starts_at").order("starts_at");
  if (error) return { error: `Nothing was copied: ${error.message}` };
  if (charge?.charge_rate != null) {
    const { error: cErr } = await supabase.from("shift_charges").upsert(made.map((m) => ({ shift_id: m.id, charge_rate: charge.charge_rate })));
    if (cErr) console.error("copyShift charge rates", cErr.message);
  }

  type Booked = { profile_id: string; status: string; response: string; release_requested_at: string | null; profiles: { first_name: string; last_name: string } };
  const keep = staff === "keep" ? (s.shift_applications as unknown as Booked[]).filter(isStaying) : [];
  let results: CopiedBooking[] = [];
  if (keep.length) {
    const { data: booking, error: bErr } = await supabase.rpc("copy_bookings", { p_from: made.map(() => shiftId), p_to: made.map((m) => m.id) });
    if (bErr) console.error("copyShift bookings", bErr.message);
    results = bErr
      ? made.flatMap((m) => keep.map((a) => ({ shift_id: m.id, profile_id: a.profile_id, name: `${a.profiles.first_name} ${a.profiles.last_name}`, issues: ["The booking failed, so assign them yourself"] })))
      : booking as CopiedBooking[];
  }
  const shifts = made.map((m) => {
    const mine = results.filter((r) => r.shift_id === m.id);
    return { id: m.id as string, date: londonDate(m.starts_at), ok: mine.filter((r) => !r.issues.length), leftOff: mine.filter((r) => r.issues.length) };
  });

  // One notification per person covering all their new dates, not one per date
  if (keep.length) {
    const { data: names } = await supabase.from("shifts").select("sites(name), positions(name)").eq("id", shiftId).single();
    const n = names as unknown as { sites: { name: string } | null; positions: { name: string } | null } | null;
    await Promise.all(keep.map(async (a) => {
      const days = shifts.filter((x) => x.ok.some((c) => c.profile_id === a.profile_id)).map((x) => fmtDay(`${x.date}T12:00:00Z`));
      if (!days.length) return;
      await sendPush([a.profile_id], days.length === 1 ? "You've been booked on a shift" : `You've been booked on ${days.length} shifts`,
        `${n?.positions?.name} at ${n?.sites?.name}, ${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)} on ${days.join(", ")}. Please accept or decline in the app.`, "/me");
    }));
  }
  revalidatePath("/shifts");
  revalidatePath("/shifts/calendar");
  return { shifts: shifts.map((x) => ({ id: x.id, date: x.date, booked: x.ok.map((c) => c.name), leftOff: x.leftOff.map((c) => ({ name: c.name, why: c.issues.join("; ") })) })) };
}

async function shiftSummary(shiftId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("shifts").select("starts_at, ends_at, hourly_rate, job_type, sites(name), positions(name)").eq("id", shiftId).single();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d: any = data;
  return `${d.positions?.name} at ${d.sites?.name}${d.job_type ? ` (${d.job_type})` : ""}, ${fmtDay(d.starts_at)} ${fmtTime(d.starts_at)}–${fmtTime(d.ends_at)}${d.hourly_rate ? `, £${Number(d.hourly_rate).toFixed(2)}/hr` : ""}`;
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

/** Answer someone who applied. Taking off someone already booked goes through removeStaff, which records why. */
export async function decide(shiftId: string, profileId: string, status: "confirmed" | "declined", form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  // Long hours or short rest: the manager can still confirm, with a reason that's kept on the booking
  let hoursReason: string | null = null;
  if (status === "confirmed") {
    const { data: hours, error: hErr } = await supabase.rpc("working_time_issues", { p_shift: shiftId, p_profile: profileId });
    if (hErr) throw new Error(hErr.message);
    const reason = str(form, "override_reason");
    if (hours?.length && !reason) {
      redirect(`/shifts/${shiftId}?${new URLSearchParams({ confirm_error: `Not confirmed. Give a reason to book them anyway: ${hours.join("; ")}.` })}`);
    }
    if (hours?.length) hoursReason = `${reason} [Overrode: ${hours.join("; ")}]`;
  }
  // Confirming someone who was offered the shift with an override: keep the manager's reason on the booking
  const { data: offer } = status === "confirmed"
    ? await supabase.from("shift_offers").select("override_reason").eq("shift_id", shiftId).eq("profile_id", profileId).maybeSingle()
    : { data: null };
  const overrideReason = [offer?.override_reason, hoursReason].filter(Boolean).join(" · ");
  const { data: decided, error } = await supabase.from("shift_applications")
    .update({ status, decided_at: new Date().toISOString(), decided_by: me.id, ...(status === "confirmed" ? { response: "accepted" } : {}),
      ...(overrideReason ? { override_reason: overrideReason } : {}) })
    .eq("shift_id", shiftId).eq("profile_id", profileId).eq("status", "applied").select("profile_id");
  if (error) throw new Error(error.message);
  if (!decided.length) redirect(`/shifts/${shiftId}?${new URLSearchParams({ confirm_error: "Nothing was changed: that application has already been dealt with." })}`);
  const summary = await shiftSummary(shiftId);
  await sendPush([profileId], status === "confirmed" ? "Shift confirmed" : "Shift not confirmed",
    status === "confirmed" ? `You're booked: ${summary}` : `Sorry, you haven't been chosen for this shift: ${summary}`, "/me");
  if (status === "confirmed") await standDownIfFilled(shiftId, me.id);
  revalidatePath(`/shifts/${shiftId}`);
  redirect(`/shifts/${shiftId}`); // clears any "not confirmed" message
}

/** Take someone booked off a shift. The reason stays on the booking and in the job's history; staff aren't sent it. */
export async function removeStaff(shiftId: string, profileId: string, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const reason = str(form, "removal_reason"), note = str(form, "removal_note");
  const stop = (why: string) => redirect(`/shifts/${shiftId}?${new URLSearchParams({ confirm_error: why })}`);
  if (!reason || !(reason in REMOVAL_LABEL)) return stop("Not removed. Choose a reason.");
  if (reason === "other" && !note) return stop("Not removed. Say what the other reason is.");
  const { data: removed, error } = await supabase.from("shift_applications")
    .update({ status: "declined", decided_at: new Date().toISOString(), decided_by: me.id, removal_reason: reason, removal_note: note })
    .eq("shift_id", shiftId).eq("profile_id", profileId).eq("status", "confirmed").select("profile_id");
  if (error) throw new Error(error.message);
  if (!removed.length) return stop("Nothing was changed: they're no longer booked on this shift.");
  await sendPush([profileId], "You've been taken off a shift", `You're no longer booked on: ${await shiftSummary(shiftId)}. Message the office if you weren't expecting this.`, "/me");
  revalidatePath("/shifts");
  revalidatePath("/dashboard");
  revalidatePath(`/shifts/${shiftId}`);
  redirect(`/shifts/${shiftId}`); // clears any "not removed" message
}

export type EditResult = { error?: string; broken?: { name: string; issues: string[] }[] } | null;

/** Change a shift that's already on the rota. The rules are in rpc edit_shift. Booked staff are told, and asked to accept
 *  again if it moved; people waiting on an application are told too. */
export async function editShift(shiftId: string, _prev: EditResult, form: FormData): Promise<EditResult> {
  const me = await requireManager();
  const supabase = await createClient();
  const { data: old } = await supabase.from("shifts").select("*, shift_applications(profile_id, status, response, release_requested_at)").eq("id", shiftId).maybeSingle();
  if (!old) return { error: "This shift no longer exists." };

  // Fields that can't be changed any more aren't sent, so they keep their value
  const date = str(form, "date") ?? londonDate(old.starts_at);
  const start = str(form, "start") ?? fmtTime(old.starts_at), end = str(form, "end") ?? fmtTime(old.ends_at);
  const needed = Number(str(form, "officers_needed"));
  const jobType = jobTypeFromForm(form);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ![start, end].every((t) => /^\d{2}:\d{2}$/.test(t))) return { error: "Enter the date, start and end." };
  if (!Number.isInteger(needed) || needed < 1) return { error: "Enter how many staff are needed." };
  if (!jobType) return { error: "Choose the job type." };
  const startsAt = londonToUtc(date, start);
  let endsAt = londonToUtc(date, end);
  if (endsAt <= startsAt) endsAt = londonToUtc(addDays(date, 1), end);
  const notes = str(form, "notes");

  const before = await shiftSummary(shiftId);
  const { data, error } = await supabase.rpc("edit_shift", {
    p_shift: shiftId, p_site: str(form, "site_id") ?? old.site_id, p_position: str(form, "position_id") ?? old.position_id,
    p_starts: startsAt.toISOString(), p_ends: endsAt.toISOString(), p_needed: needed, p_notes: notes,
    p_event_name: str(form, "event_name"), p_job_type: jobType, p_reason: str(form, "reason"),
  });
  if (error?.hint === "needs_reason") return { broken: JSON.parse(error.details) };
  if (error) return { error: error.message };
  const { moved, ask_again, now_filled } = data as { moved: boolean; ask_again: boolean; now_filled: boolean };

  const apps = old.shift_applications as { profile_id: string; status: string; response: string; release_requested_at: string | null }[];
  const booked = apps.filter(isStaying).map((a) => a.profile_id);
  const applied = apps.filter((a) => a.status === "applied").map((a) => a.profile_id);
  const tell = async (ids: string[], title: string, body: string, url: string) => {
    if (!ids.length) return;
    const { error: mErr } = await supabase.from("messages").insert(ids.map((profile_id) => ({ profile_id, sender_id: me.id, body })));
    if (mErr) console.error("editShift messages", mErr.message);
    await sendPush(ids, title, body, url);
  };
  let told = 0;
  if (moved && endsAt > new Date()) {
    const change = `It's now ${await shiftSummary(shiftId)}. It was ${before}.`;
    await tell(booked, "Your shift has changed", `Your shift has changed. ${change}${ask_again ? " Please accept or decline it in the app." : ""}`, "/me");
    if (ask_again) await tell(applied, "A shift you applied for has changed", `A shift you applied for has changed. ${change} If you can't do it now, withdraw in the app.`, "/me/shifts");
    told = booked.length;
  } else if (notes !== old.notes && endsAt > new Date()) {
    await tell(booked, "Shift notes updated", `The notes have changed for your shift, ${before}. ${notes ? `They now say: ${notes}` : "There are no notes now."}`, "/me");
    told = booked.length;
  }
  if (now_filled) await standDownIfFilled(shiftId, me.id);
  revalidatePath("/shifts");
  revalidatePath("/shifts/calendar");
  revalidatePath(`/shifts/${shiftId}`);
  redirect(`/shifts/${shiftId}?edited=${told}${ask_again && told ? "&ask=1" : ""}`);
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
    removal_reason: null, removal_note: null, last_chased_at: null, chase_count: 0,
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

export async function setShiftJobType(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("shifts").update({ job_type: jobTypeFromForm(form) }).eq("id", shiftId);
  if (error) throw new Error(error.message);
  revalidatePath(`/shifts/${shiftId}`);
}

export async function setShiftUniform(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("shifts").update({ uniform: uniformFromForm(form) }).eq("id", shiftId);
  if (error) throw new Error(error.message);
  revalidatePath(`/shifts/${shiftId}`);
}

/** How often staff on this shift make check calls (0 = off). Fixed once the shift starts, so the record stays true. */
export async function setShiftCheckCalls(shiftId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("shifts").update({ check_call_mins: Number(form.get("check_call_mins")) })
    .eq("id", shiftId).gt("starts_at", new Date().toISOString());
  if (error) throw new Error(error.message);
  revalidatePath(`/shifts/${shiftId}`);
}
