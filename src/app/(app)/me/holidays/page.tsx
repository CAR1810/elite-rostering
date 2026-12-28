import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { londonDate } from "@/lib/time";
import { datesOf, hrs, REQUEST_COLS, STATUS, type Balance, type HolidayRequest } from "@/lib/holidays";
import HolidayBalance from "@/components/HolidayBalance";
import HolidayForm from "@/components/HolidayForm";
import { askForHoliday, withdrawHoliday } from "./actions";

export default async function MyHolidays({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const me = await getMe();
  const { sent, error } = await searchParams;
  const supabase = await createClient();
  const [{ data: balances, error: bErr }, { data: requests, error: rErr }] = await Promise.all([
    supabase.rpc("holiday_balances").eq("profile_id", me.id),
    supabase.from("holiday_requests").select(REQUEST_COLS).eq("profile_id", me.id).order("from_date", { ascending: false }).limit(50),
  ]);
  if (bErr || rErr) throw new Error((bErr ?? rErr)!.message);
  const b = (balances as Balance[])[0] as Balance | undefined;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Holidays and time off</h1>
      {sent && <p role="status" className="card border-green-300 bg-green-50 text-sm">Request sent. It isn&apos;t booked until the office approves it.</p>}
      {error && <p role="alert" className="card border-red-200 bg-red-50 text-sm text-red-900">{error}.</p>}
      {b && b.basis !== "none" && (
        <section className="card space-y-3">
          <HolidayBalance b={b} />
          {b.basis === "irregular" && <p className="text-xs text-slate-500">You build up 12.07% of the hours you work, rounded to the nearest hour each month. Only shifts the office has approved count.</p>}
        </section>
      )}
      <section className="card space-y-3">
        <h2 className="font-semibold">Ask for time off</h2>
        <p className="text-sm text-slate-600">If it&apos;s approved, you come off any shifts you&apos;re booked on that start on those days and won&apos;t be offered others.</p>
        <HolidayForm action={askForHoliday} min={londonDate(new Date())} paid={b?.basis !== "none"} button="Send request" />
      </section>
      {!!requests?.length && (
        <section className="card space-y-1">
          <h2 className="font-semibold">My requests</h2>
          <ul className="divide-y text-sm">
            {(requests as HolidayRequest[]).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className="grow">
                  <span className="font-medium">{datesOf(r)}</span>
                  {r.hours !== null && <span className="text-slate-600"> · {r.hours > 0 ? hrs(r.hours) : "unpaid"}</span>}
                  {r.decision_reason && <span className="block text-slate-600">{r.decision_reason}</span>}
                </span>
                <span className={`pill ${STATUS[r.status].pill}`}>{STATUS[r.status].label}</span>
                {r.status === "requested" && <form action={withdrawHoliday.bind(null, r.id)}><button className="text-xs underline">Take back</button></form>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">To change an approved holiday, message the office.</p>
        </section>
      )}
    </div>
  );
}
