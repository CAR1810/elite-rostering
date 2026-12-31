import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime, hoursBetween } from "@/lib/time";
import { assignStaff, cancelShift, decide, decideRelease, sendOffers, setShiftCheckCalls, setShiftJobType, setShiftRates, setShiftUniform } from "../actions";
import UniformPicker from "@/components/UniformPicker";
import { JOB_TYPES } from "@/lib/jobType";
import { CHECK_CALL_OPTIONS, isLate, isMissed, type CheckCall } from "@/lib/checkCalls";
import { messageShift } from "../../messages/actions";
import { seenText } from "@/lib/seen";
import { replyOf } from "@/lib/replies";
import { removalText } from "@/lib/removal";
import { RemindButton, chasedText } from "@/components/RemindButton";
import RemoveStaff from "@/components/RemoveStaff";
import ShiftHistory from "@/components/ShiftHistory";
import PatrolReport from "@/components/PatrolReport";
import OfferPicker, { type Candidate } from "@/components/OfferPicker";
import { refreshHomeLocations } from "@/lib/geo";

type Shift = { id: string; starts_at: string; ends_at: string };

function doubleBookings(target: Shift, others: Shift[]) {
  const w: string[] = [];
  for (const o of others) {
    if (o.id === target.id) continue;
    if (o.starts_at < target.ends_at && o.ends_at > target.starts_at) {
      w.push(`Double-booked: already confirmed ${fmtDay(o.starts_at)} ${fmtTime(o.starts_at)}–${fmtTime(o.ends_at)}`);
    }
  }
  return w;
}

export default async function ShiftDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pushed?: string; offered?: string; assign?: string; pick?: string; messaged?: string; offer_error?: string; confirm_error?: string; edited?: string; ask?: string }> }) {
  await requireManager();
  const { id } = await params;
  const { pushed, offered, assign, pick, messaged, offer_error, confirm_error, edited, ask } = await searchParams;
  const supabase = await createClient();

  const { data: shift } = await supabase.from("shifts")
    .select("*, sites(name, address, postcode, latitude), positions(name, requires_sia)")
    .eq("id", id).maybeSingle();
  if (!shift) notFound();

  const { data: eventShifts } = shift.event_id
    ? await supabase.from("shifts").select("id, starts_at, ends_at, officers_needed, status, positions(name), shift_applications(status, response)")
        .eq("event_id", shift.event_id).order("starts_at")
    : { data: null };
  const { data: charge } = await supabase.from("shift_charges").select("charge_rate").eq("shift_id", id).maybeSingle();
  await refreshHomeLocations(supabase);
  const [{ data: candidates }, { data: offers }, { data: apps }, { data: allStaff }, { data: attendance }, { data: checkCalls }] = await Promise.all([
    supabase.rpc("offer_candidates", { p_shift: id }),
    supabase.from("shift_offers").select("profile_id, seen_at, seen_tracked, profiles!shift_offers_profile_id_fkey(first_name, last_name, phone)").eq("shift_id", id).order("sent_at"),
    supabase.from("shift_applications").select("profile_id, status, applied_at, decided_at, assigned_manually, override_reason, response, responded_at, release_reason, release_note, release_requested_at, removal_reason, removal_note, last_chased_at, chase_count, attendance_check_sent_at, attendance_reply, attendance_late_mins, attendance_note, profiles!shift_applications_profile_id_fkey(first_name, last_name, phone)").eq("shift_id", id).order("applied_at"),
    supabase.from("profiles").select("id, first_name, last_name").eq("active", true).order("last_name"),
    supabase.from("attendance").select("*").eq("shift_id", id),
    supabase.from("check_call_schedule").select("profile_id, due_at, made_at").eq("shift_id", id).order("due_at"),
  ]);
  const attPaths = (attendance ?? []).flatMap((a) => [a.clock_in_photo_path, a.clock_out_photo_path]).filter(Boolean) as string[];
  const attUrls = attPaths.length ? (await supabase.storage.from("staff-documents").createSignedUrls(attPaths, 3600)).data ?? [] : [];
  const photo = (path: string | null) => (path ? attUrls.find((u) => u.path === path)?.signedUrl ?? null : null);
  const attFor = (pid: string) => (attendance ?? []).find((a) => a.profile_id === pid);

  const applicantIds = (apps ?? []).map((a) => a.profile_id);
  const windowFrom = new Date(Date.parse(shift.starts_at) - 2 * 864e5).toISOString();
  const windowTo = new Date(Date.parse(shift.ends_at) + 2 * 864e5).toISOString();
  const { data: nearby } = applicantIds.length
    ? await supabase.from("shift_applications")
        .select("profile_id, shifts!inner(id, starts_at, ends_at, status)")
        .in("profile_id", applicantIds).eq("status", "confirmed")
        .gte("shifts.starts_at", windowFrom).lte("shifts.starts_at", windowTo)
    : { data: [] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const otherShifts = (pid: string) => (nearby ?? []).filter((n: any) => n.profile_id === pid && n.shifts.status !== "cancelled").map((n: any) => n.shifts as Shift);

  // Hours and rest warnings for everyone booked or waiting for a decision
  const hoursWarnings = new Map(await Promise.all((apps ?? []).filter((a) => a.status === "applied" || (a.status === "confirmed" && a.response !== "declined"))
    .map(async (a) => {
      const { data, error } = await supabase.rpc("working_time_issues", { p_shift: id, p_profile: a.profile_id });
      return [a.profile_id, error ? ["Couldn't check their hours and rest"] : (data as string[])] as const;
    })));

  const offeredIds = new Set((offers ?? []).map((o) => o.profile_id));
  const offerFor = (pid: string) => (offers ?? []).find((o) => o.profile_id === pid);
  const noReply = (offers ?? []).filter((o) => !applicantIds.includes(o.profile_id));
  const pushOff = new Set(((candidates ?? []) as Candidate[]).filter((c) => !c.has_push).map((c) => c.profile_id));
  const confirmed = (apps ?? []).filter((a) => a.status === "confirmed" && a.response !== "declined").length;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s: any = shift;

  return (
    <div className="space-y-6">
      {edited !== undefined && (
        <p role="status" className="card text-sm bg-green-50 border-green-300">
          Changes saved.{Number(edited) > 0 && ` ${edited} booked staff told${ask ? " and asked to accept again" : ""}.`}
        </p>
      )}
      <div className="card space-y-1">
        {s.event_name && <div className="text-sm font-medium text-slate-700">{s.event_name}</div>}
        <h1 className="text-xl font-semibold">{s.positions?.name} · {s.sites?.name}</h1>
        <p>{fmtDay(s.starts_at)}, {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} ({hoursBetween(s.starts_at, s.ends_at).toFixed(2)} hours)</p>
        <p className="text-sm text-slate-600">{s.sites?.address}, {s.sites?.postcode}</p>
        {s.notes && <p className="text-sm">Notes: {s.notes}</p>}
        <form action={setShiftJobType.bind(null, id)} className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="job_type">Job type:</label>
          <select key={s.job_type} id="job_type" name="job_type" defaultValue={s.job_type ?? ""} required className="input w-44">
            <option value="" disabled>Not set</option>
            {JOB_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
          <button className="btn-secondary">Save job type</button>
        </form>
        {Date.parse(s.starts_at) > Date.now() ? (
          <form action={setShiftCheckCalls.bind(null, id)} className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="check_call_mins">Check calls:</label>
            <select key={s.check_call_mins} id="check_call_mins" name="check_call_mins" defaultValue={s.check_call_mins ?? 0} className="input w-44">
              <option value={0}>Off</option>
              {CHECK_CALL_OPTIONS.map(([mins, label]) => <option key={mins} value={mins}>{label}</option>)}
            </select>
            <button className="btn-secondary">Save check calls</button>
          </form>
        ) : (
          <p className="text-sm">Check calls: {CHECK_CALL_OPTIONS.find(([mins]) => mins === s.check_call_mins)?.[1].toLowerCase() ?? "off"}</p>
        )}
        <p className="text-sm">Uniform: {s.uniform ?? <span className="text-amber-700">not set</span>}</p>
        <details className="text-sm">
          <summary className="cursor-pointer underline text-slate-600">Change uniform for this shift</summary>
          <form action={setShiftUniform.bind(null, id)} className="space-y-2 mt-2">
            <UniformPicker value={s.uniform} />
            <button className="btn-secondary">Save uniform</button>
          </form>
        </details>
        <p className="text-sm font-medium">{confirmed}/{s.officers_needed} confirmed · status: {s.status}</p>
        <form action={setShiftRates.bind(null, id)} className="flex flex-wrap items-end gap-2 text-sm pt-2">
          <div><label className="label">Charge (£/hr)</label><input name="charge_rate" type="number" step="0.01" min={0} defaultValue={charge?.charge_rate ?? ""} className="input w-28" /></div>
          <div><label className="label">Pay (£/hr)</label><input name="hourly_rate" type="number" step="0.01" min={0} defaultValue={s.hourly_rate ?? ""} className="input w-28" /></div>
          <button className="btn-secondary">Save rates</button>
          <span className="text-slate-600 pb-2">
            {charge?.charge_rate != null && s.hourly_rate != null
              ? `Margin £${(Number(charge.charge_rate) - Number(s.hourly_rate)).toFixed(2)}/hr (${Number(charge.charge_rate) > 0 ? (((Number(charge.charge_rate) - Number(s.hourly_rate)) / Number(charge.charge_rate)) * 100).toFixed(1) : "0"}%)`
              : "Set both rates to see the margin"}
          </span>
        </form>
        <p className="pt-2 flex flex-wrap gap-2">
          {s.status !== "cancelled" && <Link href={`/shifts/${id}/edit`} className="btn">Edit shift</Link>}
          <Link href={`/shifts/${id}/copy`} className="btn-secondary">Copy to other dates</Link>
        </p>
        {s.status !== "cancelled" && (
          <form action={cancelShift.bind(null, id)}><button className="text-sm text-red-600 underline">Cancel this shift</button></form>
        )}
      </div>

      {eventShifts && eventShifts.length > 1 && (() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const booked = (e: any) => e.shift_applications.filter((a: any) => a.status === "confirmed" && a.response !== "declined").length;
        const live = eventShifts.filter((e) => e.status !== "cancelled");
        const need = live.reduce((t, e) => t + e.officers_needed, 0);
        const have = live.reduce((t, e) => t + Math.min(booked(e), e.officers_needed), 0);
        return (
          <section className="card space-y-2">
            <h2 className="font-semibold">{s.event_name ?? "This event"}: {eventShifts.length} start times · {have}/{need} staff booked</h2>
            <ul className="text-sm divide-y">
              {eventShifts.map((e) => (
                <li key={e.id} className={`py-1.5 flex justify-between gap-2 ${e.id === id ? "font-semibold" : ""}`}>
                  <a href={`/shifts/${e.id}`} className="underline">{fmtTime(e.starts_at)}–{fmtTime(e.ends_at)} · {(e.positions as unknown as { name: string } | null)?.name}</a>
                  <span className={e.status === "cancelled" ? "text-slate-400" : booked(e) >= e.officers_needed ? "text-green-700" : "text-red-600"}>
                    {e.status === "cancelled" ? "cancelled" : `${booked(e)}/${e.officers_needed}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })()}

      {pushed !== undefined && (
        <p className="card text-sm bg-green-50 border-green-300">
          Offer sent to {offered} officers. {pushed} phones notified. Officers without notifications on will still see it when they open the app.
        </p>
      )}

      <section className="card space-y-3">
        <h2 className="font-semibold">Staff on this shift</h2>
        <p className="text-sm text-slate-600">Applicants aren&apos;t booked until you press Confirm. Once all {s.officers_needed} place{s.officers_needed === 1 ? " is" : "s are"} filled, anyone else who applied or was offered it is sent a stand-down notification automatically.</p>
        {confirm_error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-2">{confirm_error}</p>}
        {(apps ?? []).length === 0 && <p className="text-sm text-slate-500">No one is booked or has applied yet.</p>}
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        {(apps ?? []).map((a: any) => {
          const hours = hoursWarnings.get(a.profile_id) ?? [];
          const warnings = [...doubleBookings(s, otherShifts(a.profile_id)), ...hours];
          const removed = a.status === "declined" ? removalText(a.removal_reason, a.removal_note) : null;
          // Until they reply themselves, show whether they've seen that they're booked
          const seen = a.status === "confirmed" && !a.responded_at && !a.attendance_reply && !a.release_requested_at ? seenText(offerFor(a.profile_id), a) : null;
          return (
            <div key={a.profile_id} className="border rounded-lg p-3 text-sm flex flex-wrap items-center gap-3">
              <div className="grow">
                <b>{a.profiles.first_name} {a.profiles.last_name}</b> {a.profiles.phone && <span className="text-slate-500">· {a.profiles.phone}</span>}
                <div className="text-slate-500">{a.assigned_manually ? "Assigned by a manager" : `Applied ${fmtDay(a.applied_at)} ${fmtTime(a.applied_at)}`} · {({ removed: "No longer booked", applied: "Applied, needs your decision", confirmed: "Booked", declined: "Not chosen", withdrawn: "Withdrawn" } as Record<string, string>)[removed ? "removed" : a.status]}</div>
                {removed && <div className="text-red-700 font-medium">Removed {fmtDay(a.decided_at)} {fmtTime(a.decided_at)} · {removed}</div>}
                {replyOf(a) && <div className={replyOf(a)!.cls}>{replyOf(a)!.text}{a.responded_at && a.response !== "pending" && !a.release_requested_at ? ` · ${fmtDay(a.responded_at)} ${fmtTime(a.responded_at)}` : ""}</div>}
                {seen && <div className={seen.cls}>{seen.text.replace("Seen", "Booking seen").replace("Not seen", "Booking not seen")}</div>}
                {a.status === "confirmed" && a.response === "pending" && !a.release_requested_at && (
                  <div className="text-slate-600">{chasedText(a.chase_count, a.last_chased_at) ?? "No reminder sent yet"}. Reminders also go automatically until they reply.</div>
                )}
                {a.status === "confirmed" && a.release_requested_at && (
                  <div className="text-amber-800">
                    Asked {fmtDay(a.release_requested_at)} {fmtTime(a.release_requested_at)}{a.release_note ? `: "${a.release_note}"` : ""}
                    <div className="flex gap-2 mt-1">
                      <form action={decideRelease.bind(null, id, a.profile_id, true)}><button className="btn">Approve release</button></form>
                      <form action={decideRelease.bind(null, id, a.profile_id, false)}><button className="btn-secondary">Refuse</button></form>
                    </div>
                  </div>
                )}
                {a.override_reason && <div className="text-slate-600">Manager&apos;s comment: {a.override_reason}</div>}
                {a.status === "confirmed" && a.response !== "declined" && (() => {
                  const at = attFor(a.profile_id);
                  return (
                    <div className="flex flex-wrap gap-4 mt-1">
                      <span>{at?.clock_in_at ? `Clocked in ${fmtTime(at.clock_in_at)} (${at.clock_in_distance_m} m from site)` : "Not clocked in"}{at?.clock_in_sent_late && <SentLate />}</span>
                      {at?.clock_out_at && <span>Clocked out {fmtTime(at.clock_out_at)}{at?.clock_out_sent_late && <SentLate />}</span>}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {photo(at?.clock_in_photo_path) && <a href={photo(at.clock_in_photo_path)!} target="_blank"><img src={photo(at.clock_in_photo_path)!} alt="Clock-in photo" className="h-16 rounded border" /></a>}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {photo(at?.clock_out_photo_path) && <a href={photo(at.clock_out_photo_path)!} target="_blank"><img src={photo(at.clock_out_photo_path)!} alt="Clock-out photo" className="h-16 rounded border" /></a>}
                    </div>
                  );
                })()}
                <CheckCallSummary calls={(checkCalls ?? []).filter((c) => c.profile_id === a.profile_id)} />
                {warnings.map((w) => <div key={w} className="text-amber-700">⚠ {w}</div>)}
              </div>
              {a.status === "applied" && (
                <>
                  <form action={decide.bind(null, id, a.profile_id, "confirmed")} className="flex flex-wrap gap-2">
                    {hours.length > 0 && <input name="override_reason" required aria-label="Reason for booking them anyway" className="input w-56" placeholder="Reason for booking anyway" />}
                    <button className="btn">{hours.length > 0 ? "Confirm anyway" : "Confirm"}</button>
                  </form>
                  <form action={decide.bind(null, id, a.profile_id, "declined")}><button className="btn-secondary">Decline</button></form>
                </>
              )}
              {a.status === "confirmed" && a.response === "pending" && !a.release_requested_at && s.status !== "cancelled" && Date.parse(s.starts_at) > Date.now() && (
                <RemindButton shiftId={id} profileId={a.profile_id} />
              )}
              {a.status === "confirmed" && (
                <RemoveStaff shiftId={id} profileId={a.profile_id} name={`${a.profiles.first_name} ${a.profiles.last_name}`} clockedIn={Boolean(attFor(a.profile_id)?.clock_in_at)} />
              )}
            </div>
          );
        })}
      </section>

      {noReply.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Offered, no reply yet ({noReply.length})</h2>
          <p className="text-sm text-slate-600">{noReply.filter((o) => o.seen_at).length} of {noReply.length} have seen it. Seen means the shift came up on their screen in the app. Reading only the pop-up on a locked phone doesn&apos;t count.</p>
          <ul className="text-sm divide-y">
            {noReply.map((o) => {
              const p = o.profiles as unknown as { first_name: string; last_name: string; phone: string | null };
              const seen = seenText(o);
              return (
                <li key={o.profile_id} className="py-1.5 flex flex-wrap justify-between gap-x-3">
                  <span>{p.first_name} {p.last_name}{p.phone && <span className="text-slate-500"> · {p.phone}</span>}</span>
                  <span className={seen?.cls ?? "text-slate-500"}>{seen?.text ?? "Not known if seen"}{!o.seen_at && pushOff.has(o.profile_id) && " · notifications off"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <PatrolReport shiftId={id} />

      <ShiftHistory shiftId={id} />

      {confirmed > 0 && (
        <form action={messageShift.bind(null, id)} className="card space-y-2">
          <h2 className="font-semibold">Message everyone booked on this shift</h2>
          {messaged && <p className="text-sm text-green-700">Sent to {messaged} staff.</p>}
          <textarea name="body" required rows={2} className="input" placeholder="e.g. Please arrive 15 minutes early for a briefing" />
          <button className="btn-secondary">Send to {confirmed} staff</button>
        </form>
      )}

      {s.status !== "cancelled" && (
        <form action={assignStaff.bind(null, id)} className="card space-y-3">
          <h2 className="font-semibold">Assign someone directly</h2>
          <p className="text-sm text-slate-600">Books them straight onto the shift and notifies them. If they don&apos;t meet the usual rules, you&apos;ll need to override and say why.</p>
          {assign && assign !== "assigned" && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-2">{assign}</p>}
          {assign === "assigned" && <p className="text-sm text-green-700">Assigned and notified.</p>}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Staff member</label>
              <select name="profile_id" defaultValue={pick ?? ""} required className="input">
                <option value="">Choose...</option>
                {(allStaff ?? []).map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
              </select>
            </div>
            <div><label className="label">Manager&apos;s comment</label><input name="override_reason" className="input" placeholder="Required when overriding" /></div>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="override" defaultChecked={Boolean(pick)} /> Override the usual rules for this allocation</label>
          <button className="btn">Assign to this shift</button>
        </form>
      )}

      {s.status !== "cancelled" && (
        <form action={sendOffers.bind(null, id)} className="card space-y-3">
          <h2 className="font-semibold">Offer this shift</h2>
          <p className="text-sm text-slate-600">
            Staff who meet the rules can work this role, have a complete or conditional BS 7858 file
            {s.positions?.requires_sia ? ", hold a valid verified SIA licence of the right type" : ""}, aren&apos;t marked unavailable, aren&apos;t already booked and would have enough rest without working too many hours.
            You can still offer to others with an override and a reason.
          </p>
          <OfferPicker
            candidates={((candidates ?? []) as Candidate[]).map((c) => ({ ...c, distance_miles: c.distance_miles == null ? null : Number(c.distance_miles) }))}
            offered={[...offeredIds]} siteHasLocation={s.sites?.latitude != null} error={offer_error} />
        </form>
      )}
    </div>
  );
}

/** "Check calls: 4 made" plus the times of any that were late or missed. */
function CheckCallSummary({ calls }: { calls: CheckCall[] }) {
  const now = Date.now();
  const made = calls.filter((c) => c.made_at);
  const late = made.filter(isLate);
  const missed = calls.filter((c) => isMissed(c, now));
  if (!made.length && !missed.length) return null;
  return (
    <div>
      Check calls: {made.length} made
      {late.length > 0 && <span className="text-amber-700"> · late: {late.map((c) => `${fmtTime(c.due_at)} (made ${fmtTime(c.made_at!)})`).join(", ")}</span>}
      {missed.length > 0 && <span className="text-red-600"> · missed: {missed.map((c) => fmtTime(c.due_at)).join(", ")}</span>}
    </div>
  );
}

function SentLate() {
  return (
    <span title="The phone had no signal. This time was taken from the phone when the photo was taken, and sent later. Check the photo stamp."
      className="ml-1.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">sent later from phone</span>
  );
}
