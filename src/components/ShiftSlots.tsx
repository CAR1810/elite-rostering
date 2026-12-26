"use client";

import { useState } from "react";

type Position = { id: string; name: string };
type Slot = { key: number; position: string; count: number; start: string; end: string };

/** Rows of start time, end time, role and number of staff for one posting. */
export default function ShiftSlots({ positions }: { positions: Position[] }) {
  const first = positions[0]?.id ?? "";
  const [slots, setSlots] = useState<Slot[]>([{ key: 0, position: first, count: 1, start: "14:00", end: "22:00" }]);
  const update = (key: number, patch: Partial<Slot>) => setSlots((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const total = slots.reduce((t, s) => t + (Number(s.count) || 0), 0);

  return (
    <div className="space-y-2">
      <div className="hidden sm:grid grid-cols-[1fr_5rem_7rem_7rem_2rem] gap-2 text-xs text-slate-600">
        <span>Role</span><span>Staff</span><span>Start</span><span>End</span><span />
      </div>
      {slots.map((s) => (
        <div key={s.key} className="grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)_1rem] sm:grid-cols-[1fr_5rem_7rem_7rem_2rem] gap-2 items-center">
          <select aria-label="Role" name="slot_position" value={s.position} onChange={(e) => update(s.key, { position: e.target.value })} className="input col-span-full sm:col-span-1" required>
            {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input aria-label="Number of staff" name="slot_count" type="number" min={1} value={s.count} onChange={(e) => update(s.key, { count: Number(e.target.value) })} className="input" required />
          <input aria-label="Start time" name="slot_start" type="time" value={s.start} onChange={(e) => update(s.key, { start: e.target.value })} className="input" required />
          <input aria-label="End time" name="slot_end" type="time" value={s.end} onChange={(e) => update(s.key, { end: e.target.value })} className="input" required />
          {slots.length > 1
            ? <button type="button" onClick={() => setSlots((x) => x.filter((y) => y.key !== s.key))} className="text-red-600 text-lg" aria-label="Remove">×</button>
            : <span />}
        </div>
      ))}
      <div className="flex items-center gap-4 text-sm">
        <button type="button" className="underline"
          onClick={() => setSlots((x) => [...x, { ...x[x.length - 1], key: Date.now() }])}>
          + Add another start time
        </button>
        <span className="text-slate-600">{total} staff in total{slots.length > 1 ? ` across ${slots.length} start times` : ""}</span>
      </div>
      <p className="text-xs text-slate-500">End times earlier than the start finish the next day.</p>
    </div>
  );
}
