"use client";

import { useMemo, useState } from "react";

export type Candidate = {
  profile_id: string;
  first_name: string;
  last_name: string;
  postcode: string | null;
  has_push: boolean;
  distance_miles: number | null;
  issues: string[];
};

const RADII = [10, 25, 50, 100];

/** Pick who to offer a shift to: filter by distance from home, and tick staff who don't meet the rules with an override. */
export default function OfferPicker({ candidates, offered, siteHasLocation, error }: {
  candidates: Candidate[]; offered: string[]; siteHasLocation: boolean; error?: string;
}) {
  const [radius, setRadius] = useState<number | null>(siteHasLocation ? 25 : null);
  const [custom, setCustom] = useState("");
  const offeredSet = useMemo(() => new Set(offered), [offered]);
  const [ticked, setTicked] = useState<Set<string>>(
    () => new Set(candidates.filter((c) => !c.issues.length && !offeredSet.has(c.profile_id) && (c.distance_miles == null || c.distance_miles <= 25 || !siteHasLocation)).map((c) => c.profile_id)),
  );
  const [showUnknown, setShowUnknown] = useState(true);

  const inRange = (c: Candidate) => radius == null || (c.distance_miles != null && c.distance_miles <= radius);
  const visible = candidates.filter((c) => inRange(c) || (showUnknown && c.distance_miles == null));
  const compliant = visible.filter((c) => !c.issues.length);
  const nonCompliant = visible.filter((c) => c.issues.length);
  const further = candidates.filter((c) => c.distance_miles != null && radius != null && c.distance_miles > radius).length;
  const unknown = radius != null ? candidates.filter((c) => c.distance_miles == null).length : 0;
  const visibleIds = new Set(visible.map((c) => c.profile_id));
  const chosen = [...ticked].filter((id) => visibleIds.has(id));
  const overriding = nonCompliant.some((c) => ticked.has(c.profile_id));

  const toggle = (id: string) => setTicked((t) => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const setAll = (list: Candidate[], on: boolean) => setTicked((t) => { const n = new Set(t); list.forEach((c) => (on ? n.add(c.profile_id) : n.delete(c.profile_id))); return n; });

  const row = (c: Candidate) => (
    <label key={c.profile_id} className="flex items-start gap-2 py-0.5">
      <input type="checkbox" name="profile_ids" value={c.profile_id} checked={ticked.has(c.profile_id)} onChange={() => toggle(c.profile_id)} className="mt-1" />
      <span>
        {c.first_name} {c.last_name}
        <span className="text-xs text-slate-500">
          {" · "}{c.distance_miles != null ? `${c.distance_miles} mi` : c.postcode ? "postcode not found" : "no home postcode"}
          {!c.has_push && " · notifications off"}
          {offeredSet.has(c.profile_id) && " · already offered"}
        </span>
        {c.issues.length > 0 && <span className="block text-xs text-amber-700">{c.issues.join("; ")}</span>}
      </span>
    </label>
  );

  return (
    <div className="space-y-3 text-sm">
      {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Distance from home:</span>
        {RADII.map((r) => (
          <button type="button" key={r} disabled={!siteHasLocation} onClick={() => { setRadius(r); setCustom(""); }}
            className={`px-2.5 py-1 rounded border ${radius === r ? "bg-slate-900 text-white" : "bg-white"} disabled:opacity-40`}>{r} mi</button>
        ))}
        <input type="number" min={1} placeholder="Other" value={custom} disabled={!siteHasLocation} className="input w-20 py-1"
          onChange={(e) => { setCustom(e.target.value); if (Number(e.target.value) > 0) setRadius(Number(e.target.value)); }} />
        <button type="button" onClick={() => { setRadius(null); setCustom(""); }}
          className={`px-2.5 py-1 rounded border ${radius == null ? "bg-slate-900 text-white" : "bg-white"}`}>Any distance</button>
      </div>
      <p className="text-xs text-slate-500">
        {siteHasLocation
          ? "Straight-line distance from the site to each person's home postcode. Use Any distance for events with camping on site or travel provided."
          : "This site has no location, so distances can't be worked out. Add its postcode on the client's site page."}
        {radius != null && further > 0 && ` ${further} staff live further than ${radius} miles and are hidden.`}
      </p>
      {unknown > 0 && (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={showUnknown} onChange={(e) => setShowUnknown(e.target.checked)} />
          Show {unknown} staff with no home postcode (distance unknown)
        </label>
      )}

      <div>
        <div className="flex items-center gap-3 font-medium">
          Meet the rules ({compliant.length})
          {compliant.length > 0 && <>
            <button type="button" className="text-xs underline font-normal" onClick={() => setAll(compliant, true)}>tick all</button>
            <button type="button" className="text-xs underline font-normal" onClick={() => setAll(compliant, false)}>untick all</button>
          </>}
        </div>
        {compliant.length === 0 ? <p className="text-slate-500">No one in range meets all the rules.{nonCompliant.length > 0 ? " See the list below." : ""}</p> : <div className="grid sm:grid-cols-2 gap-x-4">{compliant.map(row)}</div>}
      </div>

      {nonCompliant.length > 0 && (
        <div className="border-t pt-2">
          <div className="font-medium">Don&apos;t meet the rules yet ({nonCompliant.length})</div>
          <p className="text-xs text-slate-500">For example not vetted yet, no SIA licence on file, not set up for this role, or too many hours or too little rest. Tick anyone you still want to offer it to. You&apos;ll be asked for an override reason.</p>
          <div className="grid sm:grid-cols-2 gap-x-4 mt-1">{nonCompliant.map(row)}</div>
        </div>
      )}

      {overriding && (
        <div className="rounded border border-amber-300 bg-amber-50 p-2 space-y-2">
          <label className="flex items-center gap-2"><input type="checkbox" name="override" required /> I&apos;m overriding the usual rules for the staff ticked above who don&apos;t meet them</label>
          <input name="override_reason" required className="input" placeholder="Manager's reason (required), e.g. SIA renewal confirmed by phone" />
        </div>
      )}

      <button className="btn" disabled={chosen.length === 0}>Send offer to {chosen.length} staff</button>
    </div>
  );
}
