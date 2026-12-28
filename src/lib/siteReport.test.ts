// Run with: npx tsx --test src/lib/siteReport.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import type { Checkpoint, Visit } from "@/lib/patrol";
import { reportPeriod, summariseSite, type SiteIncident, type SiteShift } from "@/lib/siteReport";

const at = (t: string) => `2026-12-28T${t}:00Z`;
const person = (id: string, over = {}) => ({ profile_id: id, status: "confirmed", response: "accepted", profiles: { first_name: id, last_name: "X" }, ...over });
const clock = (id: string, i: string | null, o: string | null, over = {}) =>
  ({ profile_id: id, clock_in_at: i && at(i), clock_out_at: o && at(o), adjusted_in_at: null, adjusted_out_at: null, break_minutes: 0, ...over });
const visit = (checkpoint_id: string, t: string, over = {}) => ({ id: checkpoint_id + t, checkpoint_id, at: at(t), scanned: true, away: false, ...over }) as Visit;
const shift = (over: Partial<SiteShift>): SiteShift => ({
  id: "s", starts_at: at("08:00"), ends_at: at("10:00"), status: "filled", officers_needed: 1, patrol_every_mins: null,
  positions: { name: "Guard" }, shift_applications: [], attendance: [], checkpoint_visits: [], incidents: [], ...over,
});
const gate: Checkpoint = { id: "gate", seq: 1, name: "Gate", created_at: "2026-12-01T00:00:00Z", archived_at: null };
const noon = Date.parse(at("12:00"));

test("attendance: late, missing clock times, corrected times, declined and unfilled places", () => {
  const { attendance, totals } = summariseSite([shift({
    officers_needed: 6,
    shift_applications: [person("a"), person("b"), person("c"), person("d"), person("e", { response: "declined" }), person("f", { status: "applied" })],
    attendance: [clock("a", "08:10", "10:00", { break_minutes: 20 }), clock("b", "08:25", null), clock("c", "08:40", "10:00", { adjusted_in_at: at("08:00") })],
  })], [], noon);
  assert.deepEqual(attendance[0].officers.map((o) => [o.name, o.late, o.noClockIn, o.noClockOut, o.hours]),
    [["a X", 0, false, false, 1.5], ["b X", 25, false, true, null], ["c X", 0, false, false, 2], ["d X", 0, true, false, null]]);
  assert.deepEqual([totals.hours, totals.late, totals.noClockIn, totals.noClockOut, totals.unfilled], [3.5, 1, 1, 1, 2]);
});

test("a shift in progress isn't reported as missing a clock time", () => {
  const s = shift({ shift_applications: [person("a"), person("b")], attendance: [clock("a", "08:00", null)] });
  const { totals } = summariseSite([s], [], Date.parse(at("08:05")));
  assert.deepEqual([totals.noClockIn, totals.noClockOut], [0, 0]);
});

test("patrols: hand ticks are kept apart from scans, and misses are grouped", () => {
  const s = shift({ patrol_every_mins: 30, checkpoint_visits: [visit("gate", "08:05"), visit("gate", "08:35", { scanned: false, away: true })] });
  const { patrols } = summariseSite([s, shift({ id: "none" })], [gate], noon);
  assert.equal(patrols.length, 1);
  assert.deepEqual([patrols[0].scanned, patrols[0].byHand, patrols[0].missed, patrols[0].away], [1, 1, ["Gate (2 times)"], 1]);
});

test("a cancelled shift isn't counted, but its incidents still show", () => {
  const r = summariseSite([shift({ status: "cancelled", incidents: [{ id: "i", occurred_at: at("09:00") } as SiteIncident] })], [gate], noon);
  assert.deepEqual([r.totals.shifts, r.totals.unfilled, r.incidents.length], [0, 0, 1]);
});

test("dates: bad ones fall back, and long or backwards ranges are refused", () => {
  assert.equal(reportPeriod("2026-13-45", "x").problem, null);
  assert.ok(reportPeriod("2026-12-02", "2026-12-01").problem);
  assert.equal(reportPeriod("2026-01-01", "2026-04-03").problem, null);
  assert.ok(reportPeriod("2026-01-01", "2026-04-04").problem);
});
