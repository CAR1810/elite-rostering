// Run with: npx tsx --test src/lib/clientEmail.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { clientEmail } from "../../supabase/functions/cron-alerts/clientEmail";

const base = { first_name: "Sam", last_name: "Patel", site: "Co-op, Hove", contact_name: "Jo" };

test("clock-in email uses UK time in summer", () => {
  const e = clientEmail("clockin", { ...base, starts_at: new Date("2027-07-01T08:00:00Z"), clock_in_at: new Date("2027-07-01T07:52:00Z") });
  assert.equal(e.subject, "Sam Patel is on site at Co-op, Hove");
  assert.match(e.text, /^Hello Jo,/);
  assert.match(e.text, /clocked in at Co-op, Hove at 08:52\./);
  assert.match(e.text, /Thursday,? 1 July, 09:00 start/);
});

test("late email gives the expected arrival, past midnight too", () => {
  const e = clientEmail("late", { ...base, contact_name: null, starts_at: new Date("2027-01-04T23:45:00Z"), attendance_late_mins: 30 });
  assert.match(e.text, /^Hello,/);
  assert.match(e.text, /about 30 minutes late for Co-op, Hove\. We expect them at around 00:15\./);
});
