"use client";

import Link from "next/link";
import { useActionState } from "react";
import { copyLastWeek, type CopyWeekResult } from "../actions";

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export default function CopyWeekForm({ week, shifts, existing, bookings, people }: { week: string; shifts: number; existing: number; bookings: number; people: number }) {
  const [result, action, pending] = useActionState<CopyWeekResult, FormData>(copyLastWeek.bind(null, week), null);

  if (result?.copied) return <Copied week={week} result={result} />;
  if (!shifts) return <p className="card text-sm">There&apos;s nothing to copy into this week.</p>;

  return (
    <form action={action} className="space-y-4">
      {existing > 0 && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This week already has {n(existing, "shift")}. The copies are added on top, so check you haven&apos;t copied it already.
        </p>
      )}
      <fieldset className="card space-y-2 text-sm">
        <legend className="sr-only">Staff on the copied shifts</legend>
        <h2 className="text-base font-semibold">Staff on the copied shifts</h2>
        {bookings > 0 ? (
          <>
            <label className="flex items-start gap-2 py-1">
              <input type="radio" name="staff" value="keep" required className="mt-1" />
              <span><b>Bring the same staff across</b> ({n(people, "person", "people")}, {n(bookings, "booking")})<br /><span className="text-slate-600">They&apos;re booked, notified and asked to accept. Anyone who can&apos;t work a shift is left off it and listed for you.</span></span>
            </label>
            <label className="flex items-start gap-2 py-1">
              <input type="radio" name="staff" value="open" required className="mt-1" />
              <span><b>Leave the places open</b><br /><span className="text-slate-600">Nobody is booked or notified. You can offer or assign the shifts afterwards.</span></span>
            </label>
          </>
        ) : (
          <>
            <input type="hidden" name="staff" value="open" />
            <p className="text-slate-600">Nobody was booked on these shifts, so the copies will be open. You can offer or assign them afterwards.</p>
          </>
        )}
      </fieldset>
      {result?.error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">{result.error}</p>}
      <button className="btn disabled:opacity-50" disabled={pending}>{pending ? "Copying..." : `Copy ${n(shifts, "shift")}`}</button>
    </form>
  );
}

function Copied({ week, result }: { week: string; result: NonNullable<CopyWeekResult> }) {
  const leftOff = result.leftOff ?? [];
  return (
    <section className="card space-y-3" role="status">
      <h2 className="font-semibold">{n(result.copied!, "shift")} copied</h2>
      <p className="text-sm text-slate-600">{result.booked ? `${n(result.booked, "booking")} made, awaiting replies from staff.` : "Nobody is booked yet."}</p>
      {result.warning && <p className="text-sm text-red-700">{result.warning}</p>}
      {leftOff.length > 0 && (
        <>
          <p className="text-sm text-amber-800">{n(leftOff.length, "booking")} couldn&apos;t be brought across. Those places are open: press the shift to assign someone else, or to override the rule.</p>
          <ul className="divide-y text-sm">
            {leftOff.map((l) => (
              <li key={`${l.shiftId}${l.profileId}`} className="py-2">
                <b>{l.name}</b> · <Link href={`/shifts/${l.shiftId}`} className="underline">{l.shift}</Link>
                <div className="text-amber-800">{l.why}</div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Link href={`/shifts?week=${week}`} className="btn">Back to rota</Link>
    </section>
  );
}
