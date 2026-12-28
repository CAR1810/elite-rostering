import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { SIA_PROBLEM, SIA_RECHECK_DAYS, siaCheckDue } from "@/lib/sia";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime, londonDate } from "@/lib/time";
import { verifySia } from "../actions";
import { markActive, recordProblem } from "./actions";

const uk = (d: string) => new Date(d).toLocaleDateString("en-GB", { timeZone: "Europe/London" });
const spaced = (n: string) => n.replace(/(\d{4})(?=\d)/g, "$1 ");

export default async function SiaChecksPage() {
  await requireManager();
  const supabase = await createClient();
  const today = londonDate(new Date());
  const { data, error } = await supabase.from("sia_licences")
    .select("*, profiles!sia_licences_profile_id_fkey!inner(first_name, last_name, active)")
    .eq("profiles.active", true).gte("expires_on", today);
  if (error) throw new Error(error.message);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const all = (data as any[]).sort((a, b) => a.profiles.last_name.localeCompare(b.profiles.last_name) || a.profiles.first_name.localeCompare(b.profiles.first_name));
  const problems = all.filter((l) => l.problem);
  const rows = all.filter((l) => !l.problem);
  const due = rows.filter((l) => siaCheckDue(l, today)).length;

  // Shifts these people are already booked on that need the licence
  const { data: booked, error: bErr } = problems.length
    ? await supabase.from("shift_applications")
      .select("profile_id, shifts!inner(id, starts_at, ends_at, status, sites(name), positions!inner(requires_sia, sia_licence_type))")
      .in("profile_id", problems.map((l) => l.profile_id)).eq("status", "confirmed").neq("response", "declined")
      .neq("shifts.status", "cancelled").gt("shifts.ends_at", new Date().toISOString())
    : { data: [], error: null };
  if (bErr) throw new Error(bErr.message);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shiftsOf = (l: any) => (booked as any[]).filter((b) => b.profile_id === l.profile_id && b.shifts.positions.requires_sia && b.shifts.positions.sia_licence_type === l.licence_type)
    .map((b) => b.shifts).sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">SIA licence checks</h1>
        <p className="text-sm text-slate-600">{due ? `${due} of ${rows.length} licences are due a check.` : "No licences are due a check."} Each one is due every {SIA_RECHECK_DAYS} days, because the SIA can suspend a licence before its expiry date.</p>
      </div>

      {problems.length > 0 && (
        <section className="card space-y-2 border-red-200 bg-red-50">
          <h2 className="font-semibold text-red-900">Not valid: can&apos;t be booked without an override</h2>
          <ul className="divide-y divide-red-200 text-sm">
            {problems.map((l) => {
              const shifts = shiftsOf(l);
              return (
                <li key={l.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
                  <div>
                    <Link href={`/staff/${l.profile_id}`} className="font-medium underline">{l.profiles.first_name} {l.profiles.last_name}</Link> <span className="pill pill-red">{SIA_PROBLEM[l.problem]}</span>
                    <div className="text-slate-700">{l.licence_type}, {spaced(l.licence_number)}. Recorded {uk(l.problem_at)}.</div>
                    {shifts.length > 0 ? (
                      <div className="mt-1 text-red-800">Still booked, needs replacing:
                        <ul>{shifts.map((s) => <li key={s.id}><Link href={`/shifts/${s.id}`} className="underline">{s.sites?.name}, {fmtDay(s.starts_at)} {fmtTime(s.starts_at)}</Link></li>)}</ul>
                      </div>
                    ) : <div className="text-slate-700">Not booked on any shifts that need this licence.</div>}
                  </div>
                  <form action={verifySia.bind(null, l.profile_id, l.id)}><button className="btn-secondary text-xs">The register shows it active again</button></form>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card space-y-2 text-sm">
        <h2 className="font-semibold">How to check everyone at once</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li><a href="/staff/sia-checks/watchlist" download className="underline">Download the licence numbers</a>. Don&apos;t open and save the file in Excel, because it changes the last digit of long numbers.</li>
          <li>Sign in to your free <a href="https://www.gov.uk/guidance/use-our-business-services" target="_blank" rel="noreferrer" className="underline">SIA business account</a>, open Watchlists and upload the file. You only need to upload it again when your staff change.</li>
          <li>Compare the watchlist with the list below. Record any that are suspended, revoked or missing, then mark the rest as active.</li>
        </ol>
        <p className="text-slate-600">For one person, use the <a href="https://www.gov.uk/check-a-private-security-licence" target="_blank" rel="noreferrer" className="underline">public SIA register</a>.</p>
      </section>

      <section className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left"><tr><th className="p-3"><span className="sr-only">Active</span></th><th className="p-3">Name</th><th className="p-3">Licence</th><th className="p-3">Expires</th><th className="p-3">Last checked</th><th className="p-3">Not active?</th></tr></thead>
          <tbody>
            {rows.map((l) => {
              const who = `${l.profiles.first_name} ${l.profiles.last_name}`;
              return (
                <tr key={l.id} className="border-t">
                  {/* A first check also compares the name, type and expiry date, so those have to be ticked by hand */}
                  <td className="p-3"><input type="checkbox" name="ids" value={l.id} form="active-form" defaultChecked={!!l.verified_on} aria-label={`${who}, ${l.licence_type}: active`} /></td>
                  <td className="p-3"><Link href={`/staff/${l.profile_id}`} className="font-medium underline whitespace-nowrap">{who}</Link></td>
                  <td className="p-3">{l.licence_type}<span className="block whitespace-nowrap tabular-nums text-slate-600">{spaced(l.licence_number)}</span></td>
                  <td className="p-3 tabular-nums">{uk(l.expires_on)}</td>
                  <td className="p-3"><span className={`pill ${siaCheckDue(l, today) ? "pill-amber" : "pill-green"}`}>{l.verified_on ? uk(l.verified_on) : "Never"}</span></td>
                  <td className="p-3">
                    <form action={recordProblem.bind(null, l.id)} className="flex items-center gap-2">
                      <select name="problem" required defaultValue="" className="input w-auto" aria-label={`What the SIA register shows for ${who}`}>
                        <option value="" disabled>Choose</option>
                        {Object.entries(SIA_PROBLEM).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <button className="btn-secondary text-xs">Record</button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6} className="p-6 text-slate-500">No in-date SIA licences to check yet.</td></tr>}
          </tbody>
        </table>
      </section>
      {rows.length > 0 && (
        <form id="active-form" action={markActive} className="flex flex-wrap items-center gap-3">
          <button className="btn">Mark ticked licences as active today</button>
          <span className="text-sm text-slate-600">Only tick licences you&apos;ve just seen as active on the SIA register. Your name is kept in the audit log.</span>
        </form>
      )}
    </div>
  );
}
