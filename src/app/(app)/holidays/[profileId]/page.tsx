import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { londonDate } from "@/lib/time";
import { datesOf, hrs, REQUEST_COLS, STATUS, ukDate, type Balance, type HolidayRequest } from "@/lib/holidays";
import HolidayBalance from "@/components/HolidayBalance";
import HolidayForm from "@/components/HolidayForm";
import { addAdjustment, addHoliday, cancelHoliday, saveTerms } from "../actions";

export default async function StaffHolidays({ params, searchParams }: { params: Promise<{ profileId: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireManager();
  const { profileId } = await params;
  const { error } = await searchParams;
  const supabase = await createClient();
  const [{ data: p }, { data: terms }, { data: balances, error: bErr }, { data: requests, error: rErr }, { data: adjustments }] = await Promise.all([
    supabase.from("profiles").select("id, first_name, last_name").eq("id", profileId).maybeSingle(),
    supabase.from("holiday_terms").select("basis, hours_per_year").eq("profile_id", profileId).maybeSingle(),
    supabase.rpc("holiday_balances").eq("profile_id", profileId),
    supabase.from("holiday_requests").select(REQUEST_COLS).eq("profile_id", profileId).order("from_date", { ascending: false }),
    supabase.from("holiday_adjustments").select("id, day, hours, reason, profiles!holiday_adjustments_created_by_fkey(first_name)").eq("profile_id", profileId).order("day", { ascending: false }),
  ]);
  if (!p) notFound();
  if (bErr || rErr) throw new Error((bErr ?? rErr)!.message);
  const b = (balances as Balance[])[0] as Balance | undefined;
  const today = londonDate(new Date());

  return (
    <div className="space-y-6">
      <div>
        <Link href="/holidays" className="text-sm underline">All holidays</Link>
        <h1 className="mt-1 text-2xl font-semibold">{p.first_name} {p.last_name}: holidays</h1>
        <Link href={`/staff/${p.id}`} className="text-sm underline">Staff record</Link>
      </div>
      {error && <p role="alert" className="card border-red-200 bg-red-50 text-sm text-red-900">{error}.</p>}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="card space-y-3">
          <h2 className="font-semibold">Balance</h2>
          {!b ? <p className="text-sm text-slate-600">Balances aren&apos;t on yet. <Link href="/holidays" className="underline">Choose your leave year</Link> first.</p>
            : b.basis === "none" ? <p className="text-sm text-slate-600">No paid holiday. Time off is recorded as unpaid.</p>
            : <HolidayBalance b={b} />}
        </section>

        {b && (
          <form action={saveTerms.bind(null, p.id)} key={`${terms?.basis}|${terms?.hours_per_year}`} className="card space-y-3">
            <h2 className="font-semibold">Type of holiday</h2>
            <label className="block"><span className="label">This person</span>
              <select name="basis" defaultValue={terms?.basis ?? ""} className="input">
                <option value="">Same as most staff</option>
                <option value="irregular">Hours vary: builds up 12.07% of hours worked</option>
                <option value="fixed">Fixed hours: set number of hours a year</option>
                <option value="none">No paid holiday (genuinely self-employed)</option>
              </select></label>
            <label className="block"><span className="label">Fixed hours only: holiday hours for a full year</span>
              <input name="hours_per_year" type="number" min="0" max="2000" step="0.25" defaultValue={terms?.hours_per_year ?? ""} className="input" />
              <span className="mt-1 block text-xs text-slate-500">At least 5.6 times their weekly hours, up to 28 days. 40 hours over 5 days is 224. If they started part way through the year, take off the part before they joined under Add or take off hours.</span></label>
            <button className="btn">Save</button>
          </form>
        )}
      </div>

      <section className="card space-y-3">
        <h2 className="font-semibold">Add time off for them</h2>
        <p className="text-sm text-slate-600">For requests by phone, or holiday already taken. It goes to the list waiting for an answer, so you can approve it there.</p>
        <HolidayForm action={addHoliday.bind(null, p.id)} paid={b?.basis !== "none"} button="Add request" />
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Requests</h2>
        {!requests?.length && <p className="text-sm text-slate-500">None yet.</p>}
        <ul className="divide-y text-sm">
          {(requests as HolidayRequest[]).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <span className="grow">
                <span className="font-medium">{datesOf(r)} {r.from_date.slice(0, 4)}</span>
                {r.hours !== null && <span className="text-slate-600"> · {r.hours > 0 ? hrs(r.hours) : "unpaid"}</span>}
                {r.note && <span className="block text-slate-600">&quot;{r.note}&quot;</span>}
                {r.decision_reason && <span className="block text-slate-600">Reason given: {r.decision_reason}</span>}
              </span>
              <span className={`pill ${STATUS[r.status].pill}`}>{STATUS[r.status].label}</span>
              {r.status === "approved" && (
                <details>
                  <summary className="text-xs underline">Cancel</summary>
                  <form action={cancelHoliday.bind(null, r.id)} className="mt-1"><button className="btn-secondary text-xs">Cancel it and give the hours back</button></form>
                  <p className="mt-1 text-xs text-slate-500">They won&apos;t be put back on shifts they came off.</p>
                </details>
              )}
              {r.status === "requested" && <Link href="/holidays" className="text-xs underline">Answer</Link>}
            </li>
          ))}
        </ul>
      </section>

      {b && b.basis !== "none" && (
        <section className="card space-y-3">
          <h2 className="font-semibold">Add or take off hours</h2>
          <ul className="divide-y text-sm">
            {(adjustments ?? []).map((a) => (
              <li key={a.id} className="flex justify-between gap-4 py-2">
                <span>{a.reason}<span className="block text-slate-500">Counts from {ukDate(a.day)}{a.profiles ? `, added by ${(a.profiles as unknown as { first_name: string }).first_name}` : ""}</span></span>
                <span className="whitespace-nowrap tabular-nums">{a.hours > 0 ? "+" : ""}{hrs(a.hours)}</span>
              </li>
            ))}
          </ul>
          <form action={addAdjustment.bind(null, p.id)} className="grid items-end gap-3 text-sm sm:grid-cols-6">
            <label className="sm:col-span-2"><span className="label">Why</span>
              <select name="reason" required defaultValue="" className="input">
                <option value="" disabled>Choose a reason</option>
                <option>Carried over from last leave year</option><option>Built up before using this app</option><option>Taken before using this app</option>
                <option>Built up while off sick or on family leave</option><option>Started part way through the year</option><option>Paid instead of taken (leaver)</option><option>Correction</option>
              </select></label>
            <label><span className="label">Add or take off</span><select name="sign" className="input"><option value="+">Add</option><option value="-">Take off</option></select></label>
            <label><span className="label">Hours</span><input name="hours" type="number" min="0.25" max="2000" step="0.25" required className="input" /></label>
            <label className="sm:col-span-2"><span className="label">Counts from</span><input name="day" type="date" required defaultValue={today} className="input" /></label>
            <label className="sm:col-span-5"><span className="label">Details (optional, they can see this)</span><input name="detail" maxLength={200} className="input" /></label>
            <button className="btn">Save</button>
          </form>
          <p className="text-xs text-slate-500">These can&apos;t be edited or deleted, because you must keep holiday records for 6 years. Put a mistake right with a correction.</p>
        </section>
      )}
    </div>
  );
}
