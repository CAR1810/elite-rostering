import { createClient } from "@/lib/supabase/server";
import { setShiftPatrol } from "@/app/(app)/patrols/actions";
import { PATROL_EVERY, PATROL_SELECT, patrolRounds, patrolTotals, type Checkpoint, type Visit } from "@/lib/patrol";
import { fmtTime } from "@/lib/time";

/** Patrols on one shift, for managers: each round, with who reached each checkpoint and what was missed. */
export default async function PatrolReport({ shiftId }: { shiftId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shifts").select(PATROL_SELECT).eq("id", shiftId).single();
  if (error) throw new Error(error.message);
  const checkpoints = (data.sites as unknown as { site_checkpoints: Checkpoint[] }).site_checkpoints;
  const visits = data.checkpoint_visits as unknown as Visit[];
  if (!checkpoints.some((c) => !c.archived_at) && !visits.length) return null;
  const now = Date.now();
  const rounds = patrolRounds(data, checkpoints, visits, now);
  const { done, missed } = patrolTotals(rounds);
  const every = data.patrol_every_mins || 0;

  return (
    <section id="patrols" className="card space-y-3 scroll-mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold grow">Patrols</h2>
        {done > 0 && <span className="pill pill-green">{done} done</span>}
        {missed > 0 && <span className="pill pill-red">{missed} missed</span>}
      </div>
      <form action={setShiftPatrol.bind(null, shiftId)} className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="patrol_every_mins">How often on this shift:</label>
        <select key={every} id="patrol_every_mins" name="patrol_every_mins" defaultValue={every} className="input w-44">
          <option value={0}>No patrols</option>
          {PATROL_EVERY.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
        </select>
        <button className="btn-secondary">Save</button>
      </form>
      {data.status !== "cancelled" && rounds.map((r, i) => r.stops.length > 0 && (
        <details key={r.from} open={r.from <= now && r.stops.some((s) => s.state !== "done")} className="border-t pt-2 text-sm">
          <summary className="cursor-pointer">
            <b>{rounds.length > 1 ? `Patrol ${i + 1}` : "Patrol"}</b> <span className="tabular-nums">{fmtTime(new Date(r.from))}–{fmtTime(new Date(r.to))}</span>
            <span className="text-slate-600"> · {r.stops.filter((s) => s.visit).length} of {r.stops.length} done</span>
          </summary>
          <ul className="divide-y mt-1">
            {r.stops.map(({ checkpoint, visit, state }) => (
              <li key={checkpoint.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="grow font-medium">{checkpoint.name}{checkpoint.archived_at && <span className="font-normal text-slate-500"> (removed)</span>}</span>
                {visit ? (
                  <>
                    {!visit.scanned && <span className="pill pill-amber whitespace-normal">Not scanned: {visit.note}</span>}
                    {visit.away && <span className="pill pill-amber">{visit.distance_m} m from site</span>}
                    {visit.distance_m === null && <span className="pill">No location</span>}
                    {visit.sent_late && <span className="pill" title="The phone had no signal. The time was taken from the phone and sent later.">Sent later from phone</span>}
                    <span className="text-green-700 tabular-nums">✓ {fmtTime(visit.at)} {visit.profiles?.first_name} {visit.profiles?.last_name}</span>
                  </>
                ) : <span className={state === "missed" ? "font-medium text-red-600" : "text-slate-500"}>{state === "missed" ? "Missed" : r.from > now ? "Later" : "To do"}</span>}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}
