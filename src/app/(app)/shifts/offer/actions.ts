"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/auth";
import { MAX_OFFER_SHIFTS, planOffer } from "@/lib/offers";
import { sendPush } from "@/lib/push";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime } from "@/lib/time";
import { loadOffer, type OfferShift } from "./load";

export type OfferResult = { error?: string; offers?: number; shifts?: number; people?: number; noPush?: string[]; skipped?: string[]; warning?: string } | null;

const line = (s: OfferShift) => `${fmtDay(s.starts_at)} ${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)} at ${s.sites?.name}`;

/** Offer several shifts to several staff at once. Each person gets one notification covering all the shifts they're sent. */
export async function offerShifts(_prev: OfferResult, form: FormData): Promise<OfferResult> {
  const me = await requireManager();
  const supabase = await createClient();
  const shiftIds = [...new Set(form.getAll("shift").map(String))];
  const ticked = new Set(form.getAll("profile_ids").map(String));
  if (!shiftIds.length || shiftIds.length > MAX_OFFER_SHIFTS) return { error: `Choose between 1 and ${MAX_OFFER_SHIFTS} shifts.` };
  if (!ticked.size) return { error: "Choose at least one member of staff." };
  const radius = Number(form.get("radius")) || null;
  const reason = (form.get("override_reason") ?? "").toString().trim();
  const overriding = form.get("override") === "on" && reason !== "";

  // Check everything again now: someone may have been booked, or a shift filled, since the page was opened
  let loaded;
  try {
    loaded = await loadOffer(supabase, shiftIds);
  } catch (e) {
    console.error("offerShifts", e);
    return { error: "Nothing was sent, because the staff couldn't be checked. Please try again." };
  }
  const plans = loaded.people.filter((p) => ticked.has(p.id)).map((p) => planOffer(p, radius, form.get("unknown") === "on")).filter((p) => p.send.length);
  const going = plans.filter((p) => !p.needsOverride || overriding);
  const skipped = plans.filter((p) => p.needsOverride && !overriding).map((p) => p.person.name);
  if (!going.length) {
    return { error: skipped.length ? `Nothing was sent. ${skipped.join(", ")} don't meet the rules. Tick override and give a reason to offer to them.`
      : "Nothing was sent. These shifts have been filled, or already offered to everyone you ticked." };
  }

  const rows = going.flatMap((p) => p.send.map((c) => ({
    shift_id: c.shiftId, profile_id: p.person.id, offered_by: me.id, distance_miles: c.miles,
    override_reason: c.issues.length ? `${reason} [Overrode: ${c.issues.join("; ")}]` : null,
  })));
  // Only rows that are really new come back, so pressing twice never notifies anyone twice
  const made: { shift_id: string; profile_id: string }[] = [];
  let failed = false;
  for (let i = 0; i < rows.length && !failed; i += 500) {
    const { data, error } = await supabase.from("shift_offers")
      .upsert(rows.slice(i, i + 500), { onConflict: "shift_id,profile_id", ignoreDuplicates: true }).select("shift_id, profile_id");
    if (error) { console.error("offerShifts", error.message); failed = true; } else made.push(...data);
  }
  if (!made.length) return { error: failed ? "Nothing was sent. Please try again." : "These offers have already been sent." };

  // People sent the same shifts share one message
  const shiftsFor = new Map<string, Set<string>>();
  for (const m of made) shiftsFor.set(m.profile_id, (shiftsFor.get(m.profile_id) ?? new Set()).add(m.shift_id));
  const groups = new Map<string, { shifts: OfferShift[]; people: string[] }>();
  for (const [person, ids] of shiftsFor) {
    const shifts = loaded.shifts.filter((s) => ids.has(s.id));
    const key = shifts.map((s) => s.id).join();
    if (!groups.has(key)) groups.set(key, { shifts, people: [] });
    groups.get(key)!.people.push(person);
  }
  const list = [...groups.values()];
  let pushFailed = false;
  for (let i = 0; i < list.length; i += 10) {
    const sent = await Promise.all(list.slice(i, i + 10).map(({ shifts, people }) => {
      const more = shifts.length - 3;
      return sendPush(people, shifts.length === 1 ? "New shift available" : `${shifts.length} new shifts available`,
        `${shifts.slice(0, 3).map(line).join("; ")}${more > 0 ? `; and ${more} more` : ""}. Apply in the app for any you want. Not guaranteed until the office confirms you.`, "/me/shifts");
    }));
    if (sent.some((r) => "error" in r)) pushFailed = true;
  }

  revalidatePath("/shifts");
  revalidatePath("/invitations");
  const warning = [
    failed && "Some offers couldn't be saved. Go back and send again: nobody will be notified twice for the same shift.",
    pushFailed && "Some notifications couldn't be sent, but the shifts are in the app for those staff.",
  ].filter(Boolean).join(" ");
  return {
    offers: made.length, shifts: new Set(made.map((m) => m.shift_id)).size, people: shiftsFor.size, skipped, warning,
    noPush: going.filter((p) => !p.person.hasPush && shiftsFor.has(p.person.id)).map((p) => p.person.name),
  };
}
