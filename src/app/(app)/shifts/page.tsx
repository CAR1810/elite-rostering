import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc, weekStart } from "@/lib/time";
import { announce, createShifts } from "./actions";
import ShiftSlots from "@/components/ShiftSlots";
import ClientSitePicker from "@/components/ClientSitePicker";
import UniformPicker from "@/components/UniformPicker";
import { ShiftStaff, StaffLegend, needsAction } from "@/components/ShiftStaff";

const STATUS_STYLE: Record<string, string> = {
  open: "border-amber-300 bg-amber-50",
  filled: "border-slate-200 bg-white",
  cancelled: "border-slate-200 bg-slate-100 line-through opacity-60",
};

export default async function ShiftsPage({ searchParams }: { searchParams: Promise<{ week?: string; posted?: string; count?: string }> }) {
  await requireManager();
  const { week: w, posted, count } = await searchParams;
  const week = weekStart(w);
  const supabase = await createClient();
  const from = londonToUtc(week, "00:00").toISOString();
  const to = londonToUtc(addDays(week, 7), "00:00").toISOString();

  const [{ data: shifts }, { data: sites }, { data: positions }] = await Promise.all([
    supabase.from("shifts")
      .select("id, starts_at, ends_at, officers_needed, status, event_name, job_type, sites(name, clients(name)), positions(name), shift_applications(profile_id, status, response, release_reason, release_requested_at, last_chased_at, chase_count, profiles!shift_applications_profile_id_fkey(first_name, last_name))")
      .gte("starts_at", from).lt("starts_at", to).order("starts_at"),
    supabase.from("sites").select("id, name, client_id, job_type, clients(name)").eq("active", true).order("name"),
    supabase.from("positions").select("id, name").order("name"),
  ]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byDay = (d: string) => (shifts ?? []).filter((s: any) => londonDate(s.starts_at) === d);
  const today = londonDate(new Date());
  const open = (shifts ?? []).filter((s) => s.status === "open").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Rota</h1>
        <Link className="btn-secondary" href={`/shifts/calendar?month=${week.slice(0, 7)}`}>Month calendar</Link>
        <Link className="btn-secondary" href={`/shifts?week=${addDays(week, -7)}`}>← Previous</Link>
        <span className="font-medium">Week of {fmtDay(week)}</span>
        <Link className="btn-secondary" href={`/shifts?week=${addDays(week, 7)}`}>Next →</Link>
        <span className="text-sm text-slate-600">{(shifts ?? []).length} shifts · {open} unfilled</span>
        <Link className="btn-secondary ml-auto" href="/shifts/offer">Offer several shifts</Link>
        <Link className="btn-secondary" href={`/shifts/copy-week?week=${week}`}>Copy last week into this week</Link>
      </div>

      {posted && (
        <div role="status" className="card flex flex-wrap items-center gap-3 border-green-300 bg-green-50 text-sm">
          <span>{count === "1" ? "Shift posted." : `${Number(count)} shifts posted.`} Staff don&apos;t know about {count === "1" ? "it" : "them"} until you send {count === "1" ? "it" : "them"} out.</span>
          <Link className="btn" href={`/shifts/offer?posted=${encodeURIComponent(posted)}`}>{count === "1" ? "Offer it to staff" : `Offer all ${Number(count)} to staff`}</Link>
        </div>
      )}

      <StaffLegend />

      <div className="grid md:grid-cols-7 gap-2">
        {days.map((d) => (
          <div key={d} className="min-w-0 space-y-2">
            <div className={`rounded-lg px-2 py-1 text-sm font-medium ${d === today ? "bg-hivis" : "text-slate-600"}`}>{fmtDay(d)}{d === today && <span className="md:hidden"> · Today</span>}</div>
            {byDay(d).length === 0 && <p className="px-2 text-xs text-slate-500">No shifts</p>}
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {byDay(d).map((s: any) => {
              const confirmed = s.shift_applications.filter((a: { status: string; response: string }) => a.status === "confirmed" && a.response !== "declined");
              const applied = s.shift_applications.filter((a: { status: string }) => a.status === "applied").length;
              return (
                <div key={s.id} className={`rounded-lg border p-2.5 text-[13px] leading-snug md:text-xs md:leading-snug ${STATUS_STYLE[s.status]}`}>
                  <Link href={`/shifts/${s.id}`} className="block">
                  {needsAction(s.shift_applications) && <div className="mb-1 rounded bg-red-600 px-1.5 py-0.5 text-[11px] leading-tight font-medium text-white w-fit">Needs action</div>}
                  {s.event_name && <div className="font-medium text-slate-700 truncate">{s.event_name}</div>}
                  <div className="flex flex-wrap items-center justify-between gap-x-1 text-sm font-semibold tabular-nums"><span>{fmtTime(s.starts_at)}–{fmtTime(s.ends_at)}</span>{s.status !== "cancelled" && <span title={`${confirmed.length} of ${s.officers_needed} filled`} className={`rounded px-1 text-[11px] leading-4 font-medium ${confirmed.length >= s.officers_needed ? "bg-green-100 text-green-800" : "bg-amber-200 text-amber-950"}`}>{confirmed.length}/{s.officers_needed}</span>}</div>
                  <div className="font-medium">{s.sites?.name}</div>
                  <div className="text-slate-600">{s.positions?.name}</div>
                  {s.job_type && <div className="text-slate-600">{s.job_type}</div>}
                  {applied > 0 && <div className="mt-1 text-amber-900">{applied} applied</div>}
                  </Link>
                  <ShiftStaff apps={s.shift_applications} shiftId={s.status !== "cancelled" && Date.parse(s.starts_at) > Date.now() ? s.id : undefined} />
                  {s.status !== "cancelled" && (
                    <Link href={`/shifts/${s.id}/edit`} aria-label={`Edit ${s.positions?.name} at ${s.sites?.name}, ${fmtDay(s.starts_at)} ${fmtTime(s.starts_at)}`}
                      className="mt-1 block w-fit py-1 font-medium text-slate-600 underline hover:text-slate-900">Edit</Link>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <form action={createShifts} className="card space-y-3">
        <h2 className="font-semibold">Post a shift</h2>
        <input type="hidden" name="week" value={week} />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <ClientSitePicker sites={sites ?? []} />
          <div><label className="label">Date</label><input name="date" type="date" required defaultValue={week} className="input" /></div>
          <div className="sm:col-span-3"><label className="label">Event name (optional, e.g. Summer Festival)</label><input name="event_name" className="input" /></div>
          <div><label className="label">Repeat for how many days</label><input name="repeat_days" type="number" min={1} max={31} defaultValue={1} className="input" /></div>
          <div className="sm:col-span-4"><ShiftSlots positions={positions ?? []} /></div>
          <div><label className="label">Pay rate (£/hr)</label><input name="hourly_rate" type="number" step="0.01" placeholder="Site rate" className="input" /></div>
          <div><label className="label">Charge rate (£/hr)</label><input name="charge_rate" type="number" step="0.01" placeholder="Site rate" className="input" /></div>
          <div className="sm:col-span-3 text-xs text-slate-500">Leave the rates blank to use the rates set on the site.</div>
          <details className="sm:col-span-4 text-sm">
            <summary className="cursor-pointer underline">Uniform: the site&apos;s usual uniform is used. Change it for this posting</summary>
            <div className="mt-2 space-y-2">
              <label className="flex items-center gap-2"><input type="checkbox" name="uniform_custom" /> Use this uniform instead of the site&apos;s</label>
              <UniformPicker />
            </div>
          </details>
          <div className="sm:col-span-3"><label className="label">Notes for officers</label><input name="notes" className="input" /></div>
        </div>
        <button className="btn" disabled={(sites ?? []).length === 0}>Post shift</button>
        {(sites ?? []).length === 0 && <p className="text-sm text-amber-700">Add a client and site first.</p>}
      </form>

      <form action={announce} className="card space-y-3">
        <h2 className="font-semibold">Send an announcement</h2>
        <p className="text-sm text-slate-600">Goes by push notification to every active staff member who has notifications on.</p>
        <textarea name="message" required className="input" rows={2} />
        <button className="btn">Send to everyone</button>
      </form>
    </div>
  );
}
