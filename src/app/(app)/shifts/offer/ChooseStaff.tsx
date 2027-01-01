"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { planOffer, type OfferCell, type OfferPerson, type OfferPlan } from "@/lib/offers";
import { offerShifts, type OfferResult } from "./actions";

type Shift = { id: string; hasLocation: boolean; when: string; where: string };
const n = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
const RADII = [10, 25, 50, 100];

/** Miles from home, as one figure or a range when the shifts are at different sites. */
function distance(cells: OfferCell[]) {
  const miles = cells.flatMap((c) => c.miles ?? []);
  if (!miles.length) return "distance unknown";
  const [near, far] = [Math.min(...miles), Math.max(...miles)];
  return near === far ? `${near} mi` : `${near} to ${far} mi`;
}

export default function ChooseStaff({ shifts, people }: { shifts: Shift[]; people: OfferPerson[] }) {
  const [result, action, pending] = useActionState<OfferResult, FormData>(offerShifts, null);
  const located = shifts.some((s) => s.hasLocation);
  const [radius, setRadius] = useState<number | null>(located ? 25 : null);
  const [custom, setCustom] = useState("");
  const [showUnknown, setShowUnknown] = useState(true);
  const [ticked, setTicked] = useState(() => new Set(people.filter((p) => planOffer(p, located ? 25 : null, true).ok.length).map((p) => p.id)));

  if (result?.offers) return <Sent result={result} />;

  const plans = people.map((p) => planOffer(p, radius, showUnknown));
  const meets = plans.filter((p) => p.ok.length);
  const others = plans.filter((p) => p.needsOverride);
  const done = plans.filter((p) => !p.send.length && p.offered > 0).length;
  const outOfRange = plans.filter((p) => !p.send.length && !p.offered).length;
  const chosen = [...meets, ...others].filter((p) => ticked.has(p.person.id));
  const overriding = chosen.some((p) => p.needsOverride);
  const offers = chosen.reduce((sum, p) => sum + p.send.length, 0);
  const when = new Map(shifts.map((s) => [s.id, s.when]));
  const set = (list: OfferPlan[], on: boolean) => setTicked((t) => { const x = new Set(t); list.forEach((p) => (on ? x.add(p.person.id) : x.delete(p.person.id))); return x; });

  // The same reason on several shifts is shown once
  const reasons = (cells: OfferCell[]) => {
    const by = new Map<string, string[]>();
    for (const c of cells) for (const i of c.issues) by.set(i, [...(by.get(i) ?? []), when.get(c.shiftId)!]);
    return [...by].map(([issue, on]) => (on.length === shifts.length || on.length > 3 ? `${issue}${on.length === shifts.length ? "" : ` (${on.length} shifts)`}` : `${issue} (${on.join(", ")})`)).join("; ");
  };

  const row = (p: OfferPlan) => (
    <label key={p.person.id} className="flex items-start gap-2 py-1">
      <input type="checkbox" name="profile_ids" value={p.person.id} className="mt-1" checked={ticked.has(p.person.id)} onChange={(e) => set([p], e.target.checked)} />
      <span>
        {p.person.name} <b className="font-medium">· {p.send.length} of {shifts.length}</b>
        <span className="text-xs text-slate-500">
          {" · "}{distance(p.send)}{!p.person.hasPush && " · notifications off"}{p.offered > 0 && ` · ${p.offered} already offered`}
        </span>
        {p.blocked.length > 0 && <span className="block text-xs text-amber-700">{!p.needsOverride && "Not sent: "}{reasons(p.blocked)}</span>}
      </span>
    </label>
  );

  return (
    // onSubmit rather than action, because React clears the form's ticks after an action even when it failed
    <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); const form = new FormData(e.currentTarget); startTransition(() => action(form)); }}>
      {shifts.map((s) => <input key={s.id} type="hidden" name="shift" value={s.id} />)}
      <input type="hidden" name="radius" value={radius ?? ""} />
      <details className="card" open={shifts.length <= 7}>
        <summary className="cursor-pointer font-semibold">{n(shifts.length, "shift")} to send</summary>
        <ul className="mt-2 grid sm:grid-cols-2 gap-x-4 gap-y-1">
          {shifts.map((s) => <li key={s.id}><span className="font-medium tabular-nums">{s.when}</span> <span className="text-slate-600">{s.where}</span></li>)}
        </ul>
      </details>

      <div className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">Distance from home:</span>
          {RADII.map((r) => (
            <button type="button" key={r} disabled={!located} aria-pressed={radius === r} onClick={() => { setRadius(r); setCustom(""); }}
              className={`px-2.5 py-1 rounded border ${radius === r ? "bg-slate-900 text-white" : "bg-white"} disabled:opacity-40`}>{r} mi</button>
          ))}
          <input type="number" min={1} placeholder="Other" aria-label="Other distance in miles" value={custom} disabled={!located} className="input w-20 py-1"
            onChange={(e) => { setCustom(e.target.value); if (Number(e.target.value) > 0) setRadius(Number(e.target.value)); }} />
          <button type="button" aria-pressed={radius == null} onClick={() => { setRadius(null); setCustom(""); }}
            className={`px-2.5 py-1 rounded border ${radius == null ? "bg-slate-900 text-white" : "bg-white"}`}>Any distance</button>
        </div>
        <label className={`flex items-center gap-2 text-xs ${radius == null ? "hidden" : ""}`}>
          <input type="checkbox" name="unknown" checked={showUnknown} onChange={(e) => setShowUnknown(e.target.checked)} />
          Include shifts and staff where the distance isn&apos;t known
        </label>
        <p className="text-xs text-slate-500">
          {shifts.some((s) => !s.hasLocation) && "Some of these sites have no location, so their distances aren't known. "}
          {outOfRange > 0 && `${outOfRange} staff live too far from all of these shifts and are hidden. `}
          {done > 0 && `${done} staff have already been offered every shift here they can work and are hidden.`}
        </p>

        <div>
          <div className="flex items-center gap-3 font-medium">
            Meet the rules ({meets.length})
            {meets.length > 0 && <>
              <button type="button" className="text-xs underline font-normal" onClick={() => set(meets, true)}>tick all</button>
              <button type="button" className="text-xs underline font-normal" onClick={() => set(meets, false)}>untick all</button>
            </>}
          </div>
          {meets.length > 0 && <p className="text-xs text-slate-500">Each person is only sent the shifts they can work. To offer someone a shift marked &ldquo;not sent&rdquo;, open that shift and override there.</p>}
          {meets.length === 0 ? <p className="text-slate-500">No one in range meets the rules for any of these shifts.</p> : <div className="grid sm:grid-cols-2 gap-x-4">{meets.map(row)}</div>}
        </div>

        {others.length > 0 && (
          <div className="border-t pt-2">
            <div className="font-medium">Don&apos;t meet the rules for any of these ({others.length})</div>
            <p className="text-xs text-slate-500">Tick anyone you still want to offer them to. You&apos;ll be asked for an override reason.</p>
            <div className="grid sm:grid-cols-2 gap-x-4 mt-1">{others.map(row)}</div>
          </div>
        )}

        {overriding && (
          <div className="rounded border border-amber-300 bg-amber-50 p-2 space-y-2">
            <label className="flex items-center gap-2"><input type="checkbox" name="override" required /> I&apos;m overriding the usual rules for the staff ticked above who don&apos;t meet them</label>
            <input name="override_reason" required aria-label="Override reason" className="input" placeholder="Manager's reason (required), e.g. SIA renewal confirmed by phone" />
          </div>
        )}
      </div>

      {result?.error && <p role="alert" className="text-red-700 bg-red-50 border border-red-200 rounded p-2">{result.error}</p>}
      <div className="card sticky bottom-20 md:bottom-4 flex flex-wrap items-center gap-3">
        <button className="btn disabled:opacity-50" disabled={pending || !chosen.length}>{pending ? "Sending..." : `Send to ${chosen.length} staff`}</button>
        <span role="status" className="text-slate-600">{n(offers, "offer")} in total, one notification each</span>
      </div>
    </form>
  );
}

function Sent({ result }: { result: NonNullable<OfferResult> }) {
  return (
    <section className="card space-y-3 max-w-2xl" role="status">
      <h2 className="font-semibold">{n(result.shifts!, "shift")} sent to {result.people} staff</h2>
      <p className="text-sm text-slate-600">{n(result.offers!, "offer")} in total. They can now apply in the app for any they want. Nobody is booked until you confirm them.</p>
      {result.warning && <p className="text-sm text-red-700">{result.warning}</p>}
      {result.noPush!.length > 0 && <p className="text-sm text-amber-800">Notifications are off for {result.noPush!.join(", ")}. They&apos;ll only see the shifts when they open the app.</p>}
      {result.skipped!.length > 0 && <p className="text-sm text-amber-800">Not sent to {result.skipped!.join(", ")}, who no longer meet the rules for these shifts.</p>}
      <div className="flex flex-wrap gap-2">
        <Link href="/shifts" className="btn">Back to rota</Link>
        <Link href="/invitations" className="btn-secondary">See who&apos;s replied</Link>
      </div>
    </section>
  );
}
