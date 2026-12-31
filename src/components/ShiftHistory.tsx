import { createClient } from "@/lib/supabase/server";
import { describeChange, type ShiftHistoryRow } from "@/lib/shiftHistory";
import { fmtTime } from "@/lib/time";

const fmtDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Who changed what on this job, and when. Newest first. */
export default async function ShiftHistory({ shiftId }: { shiftId: string }) {
  const supabase = await createClient();
  // shortcut: the API returns at most the latest 1,000 rows, page it if one job ever has more
  const { data, error } = await supabase.rpc("shift_history", { p_shift: shiftId });
  const rows = (data ?? []) as ShiftHistoryRow[];
  // Site and role changes are logged as ids
  const idsIn = (field: string) => rows.filter((r) => r.table_name === "shifts" && r.action === "update").flatMap((r) => (r.changes?.[field] as string[] | undefined) ?? []);
  const [siteIds, roleIds] = [idsIn("site_id"), idsIn("position_id")];
  const [{ data: sites }, { data: roles }] = await Promise.all([
    siteIds.length ? supabase.from("sites").select("id, name").in("id", siteIds) : { data: [] },
    roleIds.length ? supabase.from("positions").select("id, name").in("id", roleIds) : { data: [] },
  ]);
  const names = new Map([...(sites ?? []), ...(roles ?? [])].map((x) => [x.id as string, x.name as string]));
  const entries = rows.map((r) => ({ ...r, lines: describeChange(r, (id) => names.get(id)) })).filter((r) => r.lines.length);

  return (
    <section className="card">
      <details>
        <summary className="cursor-pointer font-semibold">Changes to this job{error ? "" : ` (${entries.length})`}</summary>
        {error
          ? <p role="alert" className="mt-2 text-sm text-red-700">The changes couldn&apos;t be loaded. Refresh the page to try again.</p>
          : (
            <ol className="mt-3 divide-y text-sm">
              {entries.map((r) => (
                <li key={r.id} className="py-2 grid gap-x-4 sm:grid-cols-[15rem_1fr]">
                  <div className="text-slate-600">
                    <div className="font-medium text-slate-900">{r.actor_name ?? "Automatic"}</div>
                    <time dateTime={r.at} className="tabular-nums">{fmtDate(r.at)}, {fmtTime(r.at)}</time>
                  </div>
                  <div className="min-w-0 break-words">{r.lines.map((l) => <div key={l}>{l}</div>)}</div>
                </li>
              ))}
              {!entries.length && <li className="py-2 text-slate-500">Nothing recorded yet.</li>}
            </ol>
          )}
      </details>
    </section>
  );
}
