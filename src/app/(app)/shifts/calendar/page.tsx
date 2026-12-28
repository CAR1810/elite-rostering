import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ShiftStaff, StaffLegend, needsAction } from "@/components/ShiftStaff";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc, weekStart } from "@/lib/time";

const DOT: Record<string, string> = { open: "bg-amber-400", filled: "bg-green-500", cancelled: "bg-slate-300" };
const CARD: Record<string, string> = { open: "border-amber-300 bg-amber-50", filled: "border-slate-200 bg-white", cancelled: "border-slate-200 bg-slate-100 line-through opacity-60" };

function monthStart(m?: string) {
  const today = londonDate(new Date());
  return `${(m ?? today).slice(0, 7)}-01`;
}
function shiftMonth(first: string, n: number) {
  const d = new Date(`${first}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; site?: string }> }) {
  await requireManager();
  const { month, site } = await searchParams;
  const first = monthStart(month);
  const next = shiftMonth(first, 1);
  const gridStart = weekStart(first);
  const weeks = Math.ceil((Date.parse(next) - Date.parse(gridStart)) / (7 * 864e5));
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i));
  const today = londonDate(new Date());

  const supabase = await createClient();
  let q = supabase.from("shifts")
    .select("id, starts_at, ends_at, officers_needed, status, site_id, event_name, job_type, sites(name), positions(name), shift_applications(status, response, release_reason, release_requested_at, profiles!shift_applications_profile_id_fkey(first_name, last_name))")
    .gte("starts_at", londonToUtc(gridStart, "00:00").toISOString())
    .lt("starts_at", londonToUtc(addDays(gridStart, weeks * 7), "00:00").toISOString())
    .order("starts_at");
  if (site) q = q.eq("site_id", site);
  const [{ data: shifts }, { data: sites }] = await Promise.all([
    q,
    supabase.from("sites").select("id, name, clients(name)").order("name"),
  ]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const on = (d: string) => (shifts ?? []).filter((s: any) => londonDate(s.starts_at) === d);
  const title = new Date(`${first}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const qs = (m: string) => `/shifts/calendar?month=${m.slice(0, 7)}${site ? `&site=${site}` : ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Calendar</h1>
        <Link className="btn-secondary" href={qs(shiftMonth(first, -1))}>← </Link>
        <span className="font-medium w-36 text-center">{title}</span>
        <Link className="btn-secondary" href={qs(next)}>→</Link>
        <Link className="btn-secondary" href={qs(today)}>Today</Link>
        <form className="flex gap-2 ml-auto" action="/shifts/calendar">
          <input type="hidden" name="month" value={first.slice(0, 7)} />
          <select name="site" defaultValue={site ?? ""} className="input w-56">
            <option value="">All sites</option>
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {(sites ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.name} ({s.clients?.name})</option>)}
          </select>
          <button className="btn-secondary">Filter</button>
        </form>
      </div>
      <div className="flex gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400" /> Unfilled</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500" /> Filled</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-300" /> Cancelled</span>
      </div>
      <StaffLegend />
      <div className="overflow-x-auto">
      <div className="grid grid-cols-7 min-w-[56rem] border-l border-t border-slate-200 bg-white rounded-xl overflow-hidden text-xs">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="border-r border-b border-slate-200 p-2 font-medium text-slate-600 bg-slate-50">{d}</div>
        ))}
        {days.map((d) => {
          const list = on(d);
          const inMonth = d >= first && d < next;
          return (
            <div key={d} className={`border-r border-b border-slate-200 p-1 min-h-28 ${inMonth ? "" : "bg-slate-50 text-slate-400"}`}>
              <Link href={`/shifts?week=${weekStart(d)}`} className={`inline-block mb-1 px-1.5 py-0.5 rounded-md font-medium tabular-nums ${d === today ? "bg-hivis text-slate-900" : ""}`}>
                {Number(d.slice(8))}
              </Link>
              <div className="space-y-1">
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {list.slice(0, 6).map((s: any) => {
                  const filled = s.shift_applications.filter((a: { status: string; response: string }) => a.status === "confirmed" && a.response !== "declined").length;
                  return (
                    <div key={s.id}>
                    <Link href={`/shifts/${s.id}`} className={`block rounded-md border p-1.5 leading-snug transition-colors hover:border-slate-400 ${CARD[s.status]}`}>
                      {needsAction(s.shift_applications) && <div className="mb-0.5 rounded bg-red-600 px-1 text-[11px] font-semibold text-white">Needs action</div>}
                      {s.event_name && <div className="truncate font-medium text-slate-700">{s.event_name}</div>}
                      <div className="flex items-center gap-1 font-semibold tabular-nums">
                        <span className={`w-2 h-2 shrink-0 rounded-full ${DOT[s.status]}`} />
                        {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)}
                      </div>
                      <div className="truncate">{s.sites?.name}</div>
                      <div className="truncate text-slate-600">{s.positions?.name}</div>
                      {s.job_type && <div className="truncate text-slate-600">{s.job_type}</div>}
                      <div>{filled}/{s.officers_needed} filled</div>
                      <ShiftStaff apps={s.shift_applications} compact />
                    </Link>
                    {s.status !== "cancelled" && (
                      <div className="flex justify-center gap-3">
                      <Link href={`/shifts/${s.id}/edit`} aria-label={`Edit ${s.positions?.name} at ${s.sites?.name}, ${fmtDay(s.starts_at)} ${fmtTime(s.starts_at)}`}
                        className="block py-1 text-[11px] font-medium text-slate-600 underline hover:text-slate-900">Edit</Link>
                      <Link href={`/shifts/${s.id}/copy`} aria-label={`Copy ${s.positions?.name} at ${s.sites?.name}, ${fmtDay(s.starts_at)} ${fmtTime(s.starts_at)}, to other dates`}
                        className="block py-1 text-[11px] font-medium text-slate-600 underline hover:text-slate-900">Copy to other dates</Link>
                      </div>
                    )}
                    </div>
                  );
                })}
                {list.length > 6 && (
                  <Link href={`/shifts?week=${weekStart(d)}`} className="text-slate-500 underline">+{list.length - 6} more</Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}
