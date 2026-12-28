// Run with: npx tsx --test src/lib/patrol.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { patrolRounds, patrolTotals, qrText, readQr, type Checkpoint, type Visit } from "@/lib/patrol";

const at = (t: string) => `2026-12-28T${t}:00Z`;
const cp = (id: string, seq: number, over: Partial<Checkpoint> = {}): Checkpoint =>
  ({ id, seq, name: id, created_at: "2026-12-01T00:00:00Z", archived_at: null, ...over });
const visit = (checkpoint_id: string, t: string, over: Partial<Visit> = {}): Visit =>
  ({ id: `${checkpoint_id}${t}`, checkpoint_id, at: at(t), scanned: true, note: null, distance_m: 5, away: false, sent_late: false, ...over });
const shift = (every: number | null, ends = "12:30") => ({ starts_at: at("08:00"), ends_at: at(ends), patrol_every_mins: every });
const states = (r: ReturnType<typeof patrolRounds>) => r.map((x) => x.stops.map((s) => s.state).join(","));

test("splits the shift into rounds, with spare time joining the last one", () => {
  const r = patrolRounds(shift(60), [cp("b", 2), cp("a", 1)], [visit("a", "07:50"), visit("b", "08:59"), visit("a", "09:00"), visit("b", "12:40")], Date.parse(at("10:30")));
  assert.equal(r.length, 4);
  assert.equal(r[3].to, Date.parse(at("12:30")));
  assert.deepEqual(states(r), ["done,done", "done,missed", "due,due", "due,done"]);
  assert.deepEqual(patrolTotals(r), { done: 4, missed: 1, due: 3 });
});

test("once per shift is one round, and patrols off or not set is none", () => {
  assert.deepEqual(states(patrolRounds(shift(1440), [cp("a", 1)], [], Date.parse(at("12:30")))), ["missed"]);
  assert.deepEqual(patrolRounds(shift(0), [cp("a", 1)], [], 0), []);
  assert.deepEqual(patrolRounds(shift(null), [cp("a", 1)], [], 0), []);
});

test("doesn't expect a checkpoint before it was added or after it was removed, but keeps its visits", () => {
  const points = [cp("new", 2, { created_at: at("09:30") }), cp("old", 1, { archived_at: at("09:30") })];
  const r = patrolRounds(shift(60, "11:00"), points, [visit("old", "09:10")], Date.parse(at("11:00")));
  assert.deepEqual(r.map((x) => x.stops.map((s) => `${s.checkpoint.id} ${s.state}`)), [["old missed"], ["old done", "new missed"], ["new missed"]]);
});

test("prefers a scan over a hand tick in the same round", () => {
  const r = patrolRounds(shift(60), [cp("a", 1)], [visit("a", "08:10", { scanned: false, note: "torn" }), visit("a", "08:20")], 0);
  assert.equal(r[0].stops[0].visit!.at, at("08:20"));
});

test("reads only our own QR codes", () => {
  assert.deepEqual(readQr(qrText("id-1", "abc")), { checkpointId: "id-1", code: "abc" });
  assert.equal(readQr("https://example.com"), null);
});
