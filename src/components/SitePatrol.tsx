import Link from "next/link";
import { addCheckpoints, removeCheckpoint, renameCheckpoint, setSitePatrol } from "@/app/(app)/patrols/actions";
import { CHECKPOINT_COLS, PATROL_EVERY } from "@/lib/patrol";
import { createClient } from "@/lib/supabase/server";

/** Patrol setup for a site: how often, and the checkpoints to visit. */
export default async function SitePatrol({ clientId, siteId, every }: { clientId: string; siteId: string; every: number | null }) {
  const supabase = await createClient();
  const { data: checkpoints, error } = await supabase.from("site_checkpoints").select(CHECKPOINT_COLS).eq("site_id", siteId).is("archived_at", null).order("seq");
  if (error) throw new Error(error.message);

  return (
    <section id="patrols" className="card space-y-4 scroll-mt-4">
      <div>
        <h2 className="font-semibold">Patrols</h2>
        <p className="text-sm text-slate-600">
          Add the places officers must visit, then print a QR code for each and fix it to the wall. Officers scan them on patrol from the app.
          Applies to security roles only, including shifts already posted here. You can change or turn it off on any one shift.
        </p>
      </div>
      <form action={setSitePatrol.bind(null, clientId, siteId)} className="flex flex-wrap items-end gap-2">
        <div>
          <label className="label" htmlFor="patrol_every_mins">How often</label>
          <select key={every ?? 0} id="patrol_every_mins" name="patrol_every_mins" defaultValue={every ?? 0} className="input w-52">
            <option value={0}>No patrols</option>
            {PATROL_EVERY.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
          </select>
        </div>
        <button className="btn-secondary">Save</button>
      </form>
      {!every && checkpoints.length > 0 && <p className="text-sm text-amber-800">Choose how often, so officers are asked to patrol.</p>}
      {every && !checkpoints.length ? <p className="text-sm text-amber-800">Add at least one checkpoint, so officers have something to scan.</p> : null}

      {checkpoints.length > 0 && (
        <>
          <ol className="divide-y border-y">
            {checkpoints.map((c, i) => (
              <li key={c.id} className="flex items-center gap-2 py-2 text-sm">
                <span className="w-6 text-slate-500 tabular-nums">{i + 1}.</span>
                <form action={renameCheckpoint.bind(null, clientId, siteId, c.id)} className="grow flex gap-2">
                  <input key={c.name} name="name" required maxLength={80} defaultValue={c.name} aria-label={`Name of checkpoint ${i + 1}`} className="input" />
                  <button className="btn-secondary">Rename</button>
                </form>
                <form action={removeCheckpoint.bind(null, clientId, siteId, c.id)}><button aria-label={`Remove ${c.name}`} className="px-2 py-2 text-red-600 underline">Remove</button></form>
              </li>
            ))}
          </ol>
          <Link href={`/checkpoint-codes/${siteId}`} className="btn">Print QR codes</Link>
        </>
      )}

      <form action={addCheckpoints.bind(null, clientId, siteId)} className="space-y-2">
        <label className="label" htmlFor="checkpoint_names">Add checkpoints, one per line in walking order</label>
        <textarea id="checkpoint_names" name="names" required rows={3} className="input" placeholder={"Front entrance\nStock room\nRear fire exit"} />
        <button className="btn-secondary">Add checkpoints</button>
      </form>
    </section>
  );
}
