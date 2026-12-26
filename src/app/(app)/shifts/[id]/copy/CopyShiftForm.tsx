"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { addDays, weekStart } from "@/lib/time";
import { copyShift, type CopyResult } from "../../actions";

const label = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const long = (d: string) => label(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

function moveMonth(first: string, n: number) {
  const d = new Date(`${first}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

export default function CopyShiftForm({ shiftId, min, month, taken, staff }: { shiftId: string; min: string; month: string; taken: string[]; staff: string[] }) {
  const [result, action, pending] = useActionState<CopyResult, FormData>(copyShift.bind(null, shiftId), null);
  const [first, setFirst] = useState(`${month.slice(0, 7)}-01`);
  const [dates, setDates] = useState<string[]>([]);
  const [keep, setKeep] = useState<"keep" | "open" | null>(staff.length ? null : "open");

  if (result?.shifts) return <Copied shifts={result.shifts} />;

  const next = moveMonth(first, 1);
  const days: string[] = [];
  for (let d = weekStart(first); d < next || days.length % 7; d = addDays(d, 1)) days.push(d);
  const toggle = (d: string) => setDates((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d].sort()));

  return (
    <form action={action} className="space-y-4">
      {dates.map((d) => <input key={d} type="hidden" name="dates" value={d} />)}
      {keep && <input type="hidden" name="staff" value={keep} />}

      <section className="card space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold mr-auto">Choose the dates</h2>
          <button type="button" className="btn-secondary" aria-label="Previous month" disabled={first <= min} onClick={() => setFirst(moveMonth(first, -1))}>←</button>
          <span className="w-32 text-center text-sm font-medium" aria-live="polite">{label(first, { month: "long", year: "numeric" })}</span>
          <button type="button" className="btn-secondary" aria-label="Next month" onClick={() => setFirst(next)}>→</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-sm">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="text-xs font-medium text-slate-500">{d}</div>)}
          {days.map((d) => {
            if (d < first || d >= next) return <div key={d} />;
            const on = dates.includes(d), has = taken.includes(d);
            return (
              <button key={d} type="button" disabled={d < min} aria-pressed={on} onClick={() => toggle(d)}
                aria-label={`${long(d)}${has ? ", already has this shift" : ""}`}
                className={`min-h-12 rounded-lg border disabled:border-transparent disabled:text-slate-300 ${on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white enabled:hover:border-slate-500"}`}>
                {Number(d.slice(8))}
                {has && <span className={`block text-[10px] leading-3 ${on ? "text-amber-200" : "text-amber-700"}`}>has shift</span>}
              </button>
            );
          })}
        </div>
        <p className="text-sm text-slate-600">
          {dates.length ? <><b>{dates.length} chosen:</b> {dates.map(long).join("; ")}</> : "Tap each date you want. You can move between months."}
        </p>
        {dates.some((d) => taken.includes(d)) && (
          <p className="text-sm text-amber-800">A date you chose already has this shift. Copying will add a second one.</p>
        )}
      </section>

      <fieldset className="card space-y-2 text-sm">
        <legend className="sr-only">Staff on the copied shifts</legend>
        <h2 className="text-base font-semibold">Staff on the copied shifts</h2>
        {staff.length > 0 ? (
          <>
            <label className="flex items-start gap-2 py-1">
              <input type="radio" name="staff_choice" className="mt-1" checked={keep === "keep"} onChange={() => setKeep("keep")} />
              <span><b>Keep the same staff</b> ({staff.join(", ")})<br /><span className="text-slate-600">They&apos;re booked, notified and asked to accept. Anyone who can&apos;t work a date is left off it and listed for you.</span></span>
            </label>
            <label className="flex items-start gap-2 py-1">
              <input type="radio" name="staff_choice" className="mt-1" checked={keep === "open"} onChange={() => setKeep("open")} />
              <span><b>Leave the places open</b><br /><span className="text-slate-600">Nobody is booked or notified. You can offer or assign the shifts afterwards.</span></span>
            </label>
          </>
        ) : <p className="text-slate-600">Nobody is booked on this shift, so the copies will be open. You can offer or assign them afterwards.</p>}
      </fieldset>

      {result?.error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">{result.error}</p>}
      <button className="btn disabled:opacity-50" disabled={pending || !dates.length || !keep}>
        {pending ? "Copying..." : dates.length ? `Copy to ${dates.length} date${dates.length === 1 ? "" : "s"}` : "Copy shift"}
      </button>
    </form>
  );
}

function Copied({ shifts }: { shifts: NonNullable<NonNullable<CopyResult>["shifts"]> }) {
  const problems = shifts.some((s) => s.leftOff.length);
  return (
    <section className="card space-y-3" role="status">
      <h2 className="font-semibold">Copied to {shifts.length} date{shifts.length === 1 ? "" : "s"}</h2>
      {problems && <p className="text-sm text-amber-800">Some staff couldn&apos;t be kept on every date. Those places are open: press the date to assign someone, or to override the rule.</p>}
      <ul className="divide-y text-sm">
        {shifts.map((s) => (
          <li key={s.id} className="py-2">
            <Link href={`/shifts/${s.id}`} className="font-medium underline">{long(s.date)}</Link>
            <span className="text-slate-600"> · {s.booked.length ? `${s.booked.join(", ")} booked, awaiting reply` : "nobody booked yet"}</span>
            {s.leftOff.map((l) => <div key={l.name} className="text-amber-800">{l.name} not booked: {l.why}</div>)}
          </li>
        ))}
      </ul>
      <Link href={`/shifts/calendar?month=${shifts[0].date.slice(0, 7)}`} className="btn">Back to calendar</Link>
    </section>
  );
}
