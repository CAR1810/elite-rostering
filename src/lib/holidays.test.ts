// Run with: npx tsx --test src/lib/holidays.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { notice, suggestHours, type Balance, type HolidayRequest } from "@/lib/holidays";

test("notice follows the gov.uk examples", () => {
  // 1 day's leave needs 3 days' notice; refusing 10 days' leave needs 11 days' notice
  assert.equal(notice({ from_date: "2027-03-10", to_date: "2027-03-10" }, "2027-03-07").short, false);
  assert.equal(notice({ from_date: "2027-03-10", to_date: "2027-03-10" }, "2027-03-08").short, true);
  assert.equal(notice({ from_date: "2027-03-20", to_date: "2027-03-29" }, "2027-01-01").refuseBy, "2027-03-09");
});

test("suggests the hours asked for, then the average week, and none for staff without paid holiday", () => {
  const r = { from_date: "2027-03-01", to_date: "2027-03-14", hours: null } as HolidayRequest;
  const b = { basis: "irregular", avg_week: 36 } as Balance;
  assert.equal(suggestHours(r, b), 72);
  assert.equal(suggestHours({ ...r, hours: 40 }, b), 40);
  assert.equal(suggestHours({ ...r, hours: 40 }, { ...b, basis: "none" }), 0);
  assert.equal(suggestHours(r, undefined), null);
});
