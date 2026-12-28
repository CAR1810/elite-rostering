import { hrs, ukDate, type Balance } from "@/lib/holidays";

/** How someone's holiday hours for the leave year add up. */
export default function HolidayBalance({ b }: { b: Balance }) {
  if (b.basis === "none") return null;
  const rows: [string, number][] = [
    [b.basis === "fixed" ? "Holiday for the year" : `Built up from ${hrs(b.hours_worked)} worked`, b.entitlement],
    ...(b.adjusted ? [["Carried over and changes by the office", b.adjusted] as [string, number]] : []),
    ["Taken or booked", -b.used],
  ];
  return (
    <div className="space-y-3 text-sm">
      <div>
        <div className={`text-4xl font-medium tabular-nums leading-none ${b.remaining < 0 ? "text-red-600" : ""}`}>{hrs(b.remaining)}</div>
        <p className="mt-1.5 text-slate-600">of paid holiday left, {ukDate(b.year_start)} to {ukDate(b.year_end)}</p>
      </div>
      <dl className="divide-y border-y">
        {rows.map(([label, n]) => (
          <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-slate-600">{label}</dt><dd className="tabular-nums whitespace-nowrap">{hrs(n)}</dd></div>
        ))}
      </dl>
      {b.requested > 0 && <p className="text-amber-700">Another {hrs(b.requested)} asked for, waiting for an answer.</p>}
      {b.building > 0 && <p className="text-slate-600">About {hrs(b.building)} more from this month&apos;s approved shifts will be added when the month ends.</p>}
    </div>
  );
}
