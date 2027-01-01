"use client";

import { useState } from "react";
import { MAX_OFFER_SHIFTS } from "@/lib/offers";

export type ShiftChoice = { id: string; day: string; time: string; site: string; role: string; event: string | null; places: number; offered: number };

export default function ChooseShifts({ shifts, picked }: { shifts: ShiftChoice[]; picked: string[] }) {
  const [ticked, setTicked] = useState(() => new Set(shifts.filter((s) => picked.includes(s.id)).map((s) => s.id)));
  const [site, setSite] = useState("");
  if (!shifts.length) return <p className="card text-sm">There are no unfilled shifts coming up.</p>;

  const shown = shifts.filter((s) => !site || s.site === site);
  const days = [...new Set(shown.map((s) => s.day))];
  const set = (list: ShiftChoice[], on: boolean) => setTicked((t) => { const n = new Set(t); list.forEach((s) => (on ? n.add(s.id) : n.delete(s.id))); return n; });
  const tooMany = ticked.size > MAX_OFFER_SHIFTS;

  return (
    <form action="/shifts/offer" className="space-y-4 text-sm">
      {[...ticked].map((id) => <input key={id} type="hidden" name="shift" value={id} />)}
      <div className="card flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">Site
          <select className="input w-64" value={site} onChange={(e) => setSite(e.target.value)}>
            <option value="">All sites</option>
            {[...new Set(shifts.map((s) => s.site))].sort().map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <button type="button" className="underline" onClick={() => set(shown, true)}>Tick all {shown.length}</button>
        <button type="button" className="underline" onClick={() => setTicked(new Set())}>Untick all</button>
      </div>
      <div className="card space-y-4">
        {days.map((d) => (
          <fieldset key={d}>
            <legend className="font-semibold">{d}</legend>
            <div className="divide-y">
              {shown.filter((s) => s.day === d).map((s) => (
                <label key={s.id} className="flex items-start gap-3 py-2">
                  <input type="checkbox" className="mt-1" checked={ticked.has(s.id)} onChange={(e) => set([s], e.target.checked)} />
                  <span>
                    <b className="tabular-nums">{s.time}</b> · {s.site}
                    <span className="block text-slate-600">{s.event && `${s.event} · `}{s.role} · {s.places} place{s.places === 1 ? "" : "s"} to fill{s.offered > 0 && ` · offered to ${s.offered} already`}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="card sticky bottom-20 md:bottom-4 flex flex-wrap items-center gap-3">
        <button className="btn disabled:opacity-50" disabled={!ticked.size || tooMany}>Next: choose staff</button>
        <span role="status" className={tooMany ? "text-red-700" : "text-slate-600"}>{ticked.size} ticked{tooMany && `. Send up to ${MAX_OFFER_SHIFTS} at a time`}</span>
      </div>
    </form>
  );
}
