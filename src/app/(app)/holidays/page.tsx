import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, fmtDay, fmtTime, londonDate } from "@/lib/time";
import { BASIS_LABEL, datesOf, dayCount, hrs, notice, REQUEST_COLS, suggestHours, ukDate, type Balance, type HolidayRequest } from "@/lib/holidays";
import { decideHoliday, saveSettings } from "./actions";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Person = { id: string; first_name: string; last_name: string };
type Booked = { profile_id: string; shifts: { id: string; starts_at: string; sites: { name: string } | null } };

function Settings({ s }: { s: { leave_year_month: number; default_basis: string } | null }) {
  return (
    <form action={saveSettings} className="grid items-end gap-3 text-sm sm:grid-cols-[1fr_2fr_auto]">
      <label><span className="label">Leave year starts on 1st</span>
        <select name="leave_year_month" required defaultValue={s?.leave_year_month ?? ""} className="input">
          <option value="" disabled>Choose the month</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select></label>
      <label><span className="label">Most staff</span>
        <select name="default_basis" required defaultValue={s?.default_basis ?? ""} className="input">
          <option value="" disabled>Choose one</option>
          <option value="irregular">Work hours that vary: build up 12.07% of hours worked</option>
          <option value="none">Get no paid holiday (genuinely self-employed)</option>
        </select></label>
      <button className="btn">Save</button>
    </form>
  );
}

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ day?: string; error?: string }> }) {
  await requireManager();
  const { day, error } = await searchParams;
  const today = londonDate(new Date());
  const on = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today;
  const supabase = await createClient();
  const [{ data: settings }, { data: people }, { data: waiting, error: wErr }, { data: coming }, { data: bal, error: bErr }, { data: balNow }] = await Promise.all([
    supabase.from("holiday_settings").select("leave_year_month, default_basis").maybeSingle(),
    supabase.from("profiles").select("id, first_name, last_name").eq("active", true).order("last_name").order("first_name"),
    supabase.from("holiday_requests").select(`${REQUEST_COLS}, profiles!holiday_requests_profile_id_fkey(id, first_name, last_name)`).eq("status", "requested").order("from_date"),
    supabase.from("holiday_requests").select(`${REQUEST_COLS}, profiles!holiday_requests_profile_id_fkey(id, first_name, last_name)`).eq("status", "approved").gte("to_date", today).order("from_date").limit(200),
    supabase.rpc("holiday_balances", { p_day: on }),
    supabase.rpc("holiday_balances", { p_day: today }),
  ]);
  if (wErr || bErr) throw new Error((wErr ?? bErr)!.message);
  type Req = HolidayRequest & { profiles: Person };
  const requests = (waiting ?? []) as unknown as Req[];
  const balances = new Map((bal as Balance[]).map((b) => [b.profile_id, b]));
  const current = new Map(((balNow ?? []) as Balance[]).map((b) => [b.profile_id, b]));
  const year = (bal as Balance[])[0];
  const { data: booked } = requests.length
    ? await supabase.from("shift_applications").select("profile_id, shifts!inner(id, starts_at, status, sites(name))")
        .in("profile_id", requests.map((r) => r.profile_id)).eq("status", "confirmed").neq("response", "declined")
        .neq("shifts.status", "cancelled").gt("shifts.starts_at", new Date().toISOString())
    : { data: [] };
  // Dates in another leave year use that year's hours, so fetch that year's balances too
  const thisYear = ((balNow ?? []) as Balance[])[0];
  const other = new Map<string, Balance[]>();
  if (thisYear) {
    for (const r of requests) {
      if (r.from_date >= thisYear.year_start && r.from_date <= thisYear.year_end) continue;
      if ([...other.values()].some((l) => l[0] && r.from_date >= l[0].year_start && r.from_date <= l[0].year_end)) continue;
      const { data, error: oErr } = await supabase.rpc("holiday_balances", { p_day: r.from_date });
      if (oErr) throw new Error(oErr.message);
      other.set(r.from_date, data as Balance[]);
    }
  }
  const inYearOf = (r: Req) => [...other.values()].flat().find((b) => b.profile_id === r.profile_id && r.from_date >= b.year_start && r.from_date <= b.year_end);
  const name = (p: Person) => `${p.first_name} ${p.last_name}`.trim();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Holidays</h1>
      {error && <p role="alert" className="card border-red-200 bg-red-50 text-sm text-red-900">{error}.</p>}

      {!settings && (
        <section className="card space-y-3 border-amber-200 bg-amber-50">
          <h2 className="font-semibold">Turn on holiday balances</h2>
          <p className="text-sm">Nobody sees a balance until you save these. Check your contracts for the leave year. You can set individual staff differently afterwards.</p>
          <Settings s={null} />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-semibold">Waiting for an answer <span className="ml-1 font-normal text-slate-500 tabular-nums">{requests.length}</span></h2>
        {!requests.length && <p className="card text-sm text-slate-500">No requests waiting.</p>}
        {requests.map((r) => {
          const b = current.get(r.profile_id);
          const later = inYearOf(r);
          const shifts = ((booked ?? []) as unknown as Booked[]).filter((a) => a.profile_id === r.profile_id && londonDate(a.shifts.starts_at) >= r.from_date && londonDate(a.shifts.starts_at) <= r.to_date)
            .sort((x, y) => x.shifts.starts_at.localeCompare(y.shifts.starts_at));
          const n = notice(r, londonDate(r.created_at));
          const days = dayCount(r);
          return (
            <article key={r.id} className="card space-y-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/holidays/${r.profile_id}`} className="font-medium underline">{name(r.profiles)}</Link>
                  <div className="text-lg font-medium">{datesOf(r)} <span className="text-sm font-normal text-slate-600">({days} {days === 1 ? "day" : "days"})</span></div>
                  {r.note && <p className="text-slate-600">&quot;{r.note}&quot;</p>}
                </div>
                {n.short && <span className="pill pill-amber">Short notice</span>}
              </div>
              {b && b.basis !== "none" && <p className="text-slate-600">{later && <><b>These dates are in the leave year from {ukDate(later.year_start)}</b>, with {hrs(later.remaining)} left in it so far. </>}{hrs(b.remaining)} of paid holiday left this leave year{b.building > 0 ? `, plus about ${hrs(b.building)} building up this month` : ""}{b.avg_week ? `. Works ${hrs(b.avg_week)} in an average week` : ""}.</p>}
              {b?.basis === "none" && <p className="text-slate-600">No paid holiday, so this is unpaid time off.</p>}
              {shifts.length > 0 && (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                  Booked on {shifts.length} {shifts.length === 1 ? "shift" : "shifts"} on those days. Approving takes them off, so you&apos;ll need cover:
                  <ul className="mt-1">{shifts.map((a) => <li key={a.shifts.id}><Link className="underline" href={`/shifts/${a.shifts.id}`}>{fmtDay(a.shifts.starts_at)} {fmtTime(a.shifts.starts_at)}, {a.shifts.sites?.name}</Link></li>)}</ul>
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3 border-t pt-3">
                <form action={decideHoliday.bind(null, r.id, true)} className="flex items-end gap-2">
                  <label><span className="label">Paid hours (0 = unpaid)</span>
                    <input name="hours" type="number" min="0" step="0.25" inputMode="decimal" required defaultValue={suggestHours(r, b) ?? ""} className="input w-40" /></label>
                  <button className="btn">{shifts.length ? "Approve and take off shifts" : "Approve"}</button>
                </form>
                <details className="grow">
                  <summary className="py-2 underline">Refuse</summary>
                  <form action={decideHoliday.bind(null, r.id, false)} className="mt-1 flex flex-wrap items-end gap-2">
                    <label className="grow"><span className="label">Reason (they&apos;ll see this)</span><input name="reason" required maxLength={500} className="input" /></label>
                    <button className="btn-secondary">Refuse</button>
                    <p className="w-full text-xs text-slate-500">{n.refuseBy >= today ? `Tell them by ${ukDate(n.refuseBy)}` : `The usual deadline to refuse was ${ukDate(n.refuseBy)}`}, unless your contracts say otherwise. You can refuse dates, but staff must still be able to take their paid holiday in the year.</p>
                  </form>
                </details>
              </div>
            </article>
          );
        })}
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Off now and coming up <span className="ml-1 font-normal text-slate-500 tabular-nums">{coming?.length ?? 0}</span></h2>
        <ul className="divide-y text-sm">
          {((coming ?? []) as unknown as Req[]).map((r) => (
            <li key={r.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
              <Link href={`/holidays/${r.profile_id}`} className="underline">{name(r.profiles)}</Link>
              <span>{r.from_date <= today && <span className="pill pill-green mr-2">Off now</span>}{datesOf(r)} · {r.hours ? hrs(r.hours) : "unpaid"}</span>
            </li>
          ))}
        </ul>
        {!coming?.length && <p className="text-sm text-slate-500">Nobody has time off booked.</p>}
      </section>

      {year && settings && (
        <section className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Balances, {ukDate(year.year_start)} to {ukDate(year.year_end)}</h2>
            <div className="flex flex-wrap gap-2 text-sm">
              <Link className="btn-secondary" href={`/holidays?day=${addDays(year.year_start, -1)}`}>Previous year</Link>
              <Link className="btn-secondary" href={`/holidays?day=${addDays(year.year_end, 1)}`}>Next year</Link>
              <a className="btn-secondary" href={`/holidays/export?day=${on}`}>Download holiday taken</a>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left"><tr><th className="pr-4">Name</th><th className="pr-4 text-right">Left</th><th className="pr-4">Type</th><th className="pr-4 text-right">Hours worked</th><th className="pr-4 text-right">Built up</th><th className="pr-4 text-right">Changes</th><th className="text-right">Taken or booked</th></tr></thead>
              <tbody>
                {(people ?? []).map((p) => {
                  const b = balances.get(p.id);
                  if (!b) return null;
                  const cell = (n: number) => <td className="py-2 pr-4 text-right">{b.basis === "none" ? "" : Number(n)}</td>;
                  return (
                    <tr key={p.id} className="border-t">
                      <td className="py-2 pr-4"><Link href={`/holidays/${p.id}`} className="underline">{name(p)}</Link></td>
                      <td className={`pr-4 text-right font-medium ${b.remaining < 0 ? "text-red-600" : ""}`}>{b.basis === "none" ? "" : Number(b.remaining)}</td>
                      <td className="pr-4 whitespace-nowrap text-slate-600">{BASIS_LABEL[b.basis]}</td>
                      {cell(b.hours_worked)}{cell(b.entitlement)}{cell(b.adjusted)}{cell(b.used)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">In hours. Built up from approved timesheets at 12.07%, rounded to the nearest hour at the end of each calendar month, up to 28 days a year. Open someone to add hours from before this app or carried over from last year. Holiday pay is worked out in payroll.</p>
          <details className="border-t pt-3 text-sm">
            <summary className="underline">Change the leave year or usual type</summary>
            <div className="mt-3"><Settings s={settings} /></div>
          </details>
        </section>
      )}
    </div>
  );
}
