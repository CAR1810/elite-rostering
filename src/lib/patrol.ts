/** How often a patrol is expected. 1440 is longer than any shift, so it means one round per shift. */
export const PATROL_EVERY: [number, string][] = [
  [30, "Every 30 minutes"], [60, "Every hour"], [90, "Every 1½ hours"], [120, "Every 2 hours"],
  [180, "Every 3 hours"], [240, "Every 4 hours"], [1440, "Once per shift"],
];

export type Checkpoint = { id: string; seq: number; name: string; created_at: string; archived_at: string | null };
export type Visit = {
  id: string; checkpoint_id: string; at: string; scanned: boolean; note: string | null;
  distance_m: number | null; away: boolean; sent_late: boolean;
  profiles?: { first_name: string; last_name: string } | null;
};
export type PatrolShift = { starts_at: string; ends_at: string; patrol_every_mins: number | null };
export type Stop = { checkpoint: Checkpoint; visit?: Visit; state: "done" | "missed" | "due" };
export type Round = { from: number; to: number; stops: Stop[] };

export const VISIT_COLS = "id, checkpoint_id, at, scanned, note, distance_m, away, sent_late";
export const CHECKPOINT_COLS = "id, seq, name, created_at, archived_at";
export const PATROL_SELECT = `id, starts_at, ends_at, status, patrol_every_mins, sites(name, site_checkpoints(${CHECKPOINT_COLS})), checkpoint_visits(${VISIT_COLS}, profiles(first_name, last_name))`;

/** Split a shift into patrol rounds and say which checkpoints were reached in each. */
export function patrolRounds(shift: PatrolShift, checkpoints: Checkpoint[], visits: Visit[], now: number): Round[] {
  if (!shift.patrol_every_mins) return [];
  const start = Date.parse(shift.starts_at), end = Date.parse(shift.ends_at), every = shift.patrol_every_mins * 60000;
  const count = Math.max(1, Math.floor((end - start) / every)); // time left over joins the last round
  const roundOf = (v: Visit) => Math.min(count - 1, Math.max(0, Math.floor((Date.parse(v.at) - start) / every)));
  const ordered = [...checkpoints].sort((a, b) => a.seq - b.seq);
  return Array.from({ length: count }, (_, i) => {
    const from = start + i * every, to = i === count - 1 ? end : from + every;
    const here = visits.filter((v) => roundOf(v) === i).sort((a, b) => Number(b.scanned) - Number(a.scanned) || a.at.localeCompare(b.at));
    const stops = ordered.flatMap((checkpoint): Stop[] => {
      const visit = here.find((v) => v.checkpoint_id === checkpoint.id);
      if (visit) return [{ checkpoint, visit, state: "done" }];
      // Only expect checkpoints that existed during this round
      if (Date.parse(checkpoint.created_at) >= to || (checkpoint.archived_at && Date.parse(checkpoint.archived_at) < to)) return [];
      return [{ checkpoint, state: now >= to ? "missed" : "due" }];
    });
    return { from, to, stops };
  });
}

export function patrolTotals(rounds: Round[]) {
  const stops = rounds.flatMap((r) => r.stops);
  const n = (state: Stop["state"]) => stops.filter((s) => s.state === state).length;
  return { done: n("done"), missed: n("missed"), due: n("due") };
}

const PREFIX = "ELITE-PATROL";
export const qrText = (checkpointId: string, code: string) => `${PREFIX}:${checkpointId}:${code}`;
export function readQr(text: string) {
  const [prefix, checkpointId, code] = text.trim().split(":");
  return prefix === PREFIX && checkpointId && code ? { checkpointId, code } : null;
}
