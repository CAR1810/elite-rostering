// Run with: npx tsx --test src/lib/sia.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { siaCheckDue } from "@/lib/sia";

const due = (l: object) => siaCheckDue({ expires_on: "2028-01-01", verified_on: null, problem: null, ...l }, "2026-12-28");

test("due when never checked or checked a week ago", () => {
  assert.equal(due({}), true);
  assert.equal(due({ verified_on: "2026-12-21" }), true);
  assert.equal(due({ verified_on: "2026-12-22" }), false);
});

test("expired and problem licences aren't asked for", () => {
  assert.equal(due({ expires_on: "2026-12-27" }), false);
  assert.equal(due({ expires_on: "2026-12-28" }), true);
  assert.equal(due({ problem: "suspended" }), false);
});
