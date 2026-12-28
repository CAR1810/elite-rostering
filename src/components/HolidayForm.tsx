/** Dates and hours for a holiday request. Used by staff for themselves and by managers for someone else. */
export default function HolidayForm({ action, min, paid, button }: { action: (f: FormData) => Promise<void>; min?: string; paid: boolean; button: string }) {
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <label><span className="label">First day off</span><input name="from" type="date" required min={min} className="input" /></label>
      <label><span className="label">Last day off</span><input name="to" type="date" required min={min} className="input" /></label>
      {paid && (
        <label><span className="label">Paid holiday hours to use</span><input name="hours" type="number" min="0" step="0.25" inputMode="decimal" className="input" />
          <span className="mt-1 block text-xs text-slate-500">Leave blank if you&apos;re not sure. Put 0 for unpaid time off.</span></label>
      )}
      <label className={paid ? "" : "sm:col-span-2"}><span className="label">Note (optional)</span><input name="note" maxLength={500} className="input" /></label>
      <button className="btn sm:col-span-2 sm:justify-self-start">{button}</button>
    </form>
  );
}
