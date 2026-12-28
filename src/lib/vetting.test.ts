// Run with: npx tsx --test src/lib/vetting.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { coversYears, findGaps } from "@/lib/vetting";

const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);

test("several addresses back to back cover 5 years", () => {
  assert.equal(coversYears([
    { from_date: ago(300), to_date: null },
    { from_date: ago(1200), to_date: ago(300) },
    { from_date: ago(2500), to_date: ago(1200) },
  ]), true);
});

test("reports the missing stretch between and before addresses", () => {
  const gaps = findGaps([
    { from_date: ago(300), to_date: null },
    { from_date: ago(1000), to_date: ago(400) },
  ]);
  assert.equal(gaps.length, 2);
  assert.equal(gaps[1].days, 100);
});

test("no addresses means the whole 5 years is missing", () => {
  assert.equal(findGaps([]).length, 1);
});
