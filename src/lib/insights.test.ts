// Run with: npx tsx --test src/lib/insights.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { summarise, type InsightShift } from "@/lib/insights";

const now = new Date("2026-12-28T12:00:00Z"); // a Monday
const att = (profile_id: string, clock_in_at: string | null, clock_out_at: string | null, extra = {}) =>
  ({ profile_id, clock_in_at, clock_out_at, adjusted_in_at: null, adjusted_out_at: null, break_minutes: 0, ...extra });
const booking = (profile_id: string, status = "confirmed", response = "accepted") => ({ profile_id, status, response });
const shift = (day: string, over: Partial<InsightShift> = {}): InsightShift => ({
  id: day, starts_at: `${day}T08:00:00Z`, ends_at: `${day}T18:00:00Z`, officers_needed: 1, hourly_rate: 13,
  sites: { clients: { name: "Acme" } }, shift_charges: { charge_rate: 20 },
  shift_applications: [booking("a")], attendance: [], ...over,
});

test("uses worked hours where known, otherwise rostered hours, in the right week", () => {
  const r = summarise([
    shift("2026-12-27", { attendance: [att("a", "2026-12-27T08:00:00Z", "2026-12-27T17:00:00Z", { break_minutes: 60 })] }),
    shift("2026-12-28"),
  ], now);
  assert.deepEqual(r.weeks.at(-2), { start: "2026-12-21", charge: 160, pay: 104, hours: 8 });
  assert.deepEqual(r.weeks.at(-1), { start: "2026-12-28", charge: 200, pay: 130, hours: 10 });
});

test("ignores declined and unconfirmed staff, and caps cover at the number needed", () => {
  const r = summarise([
    shift("2026-12-29", { officers_needed: 2, shift_applications: [booking("a"), booking("b", "confirmed", "declined"), booking("c", "applied", "pending")] }),
    shift("2026-12-29", { shift_applications: [booking("a"), booking("b")] }),
  ], now);
  assert.deepEqual(r.cover[1], { date: "2026-12-29", needed: 3, filled: 2 });
  assert.equal(r.weeks.at(-1)!.hours, 30);
});

test("sorts clock-ins into on time, late and missing, leaving out shifts not yet due", () => {
  const r = summarise([
    shift("2026-12-22", { attendance: [att("a", "2026-12-22T08:10:00Z", null)] }),
    shift("2026-12-23", { attendance: [att("a", "2026-12-23T08:11:00Z", null)] }),
    shift("2026-12-24"),
    shift("2026-12-29"),
  ], now);
  assert.deepEqual(r.clock, { onTime: 1, late: 1, missing: 1 });
});

test("counts missing rates and folds the smallest clients together", () => {
  const r = summarise([1, 2, 3, 4, 5, 6, 7].map((n) =>
    shift("2026-12-28", { sites: { clients: { name: `C${n}` } }, shift_charges: n === 1 ? null : { charge_rate: n * 10 } })), now);
  assert.equal(r.missingRates, 1);
  assert.equal(r.clients.length, 6);
  assert.deepEqual([r.clients[0].name, r.clients[5].name, r.clients[5].charge], ["C7", "2 other clients", 200]);
});
