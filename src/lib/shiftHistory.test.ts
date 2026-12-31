// Run with: npx tsx --test src/lib/shiftHistory.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { describeChange, type ShiftHistoryRow } from "@/lib/shiftHistory";

const say = (table_name: string, action: string, changes: Record<string, unknown>, over: Partial<ShiftHistoryRow> = {}) =>
  describeChange({ id: 1, at: "2027-01-04T09:00:00Z", actor_id: "m", actor_name: "Mo Boss", staff_id: "j", staff_name: "Jo Bloggs", table_name, action, changes, ...over },
    (id) => ({ s1: "Tesco", s2: "Asda" })[id]);
const booking = (changes: Record<string, unknown>, over?: Partial<ShiftHistoryRow>) => say("shift_applications", "update", changes, over);

test("removals say why, and old ones say no reason was kept", () => {
  assert.deepEqual(booking({ status: ["confirmed", "declined"], removal_reason: [null, "no_show"] }), ["Removed Jo Bloggs. No show"]);
  assert.deepEqual(booking({ status: ["confirmed", "declined"], removal_reason: [null, "other"], removal_note: [null, "Wrong site"] }), ["Removed Jo Bloggs. Other: Wrong site"]);
  assert.deepEqual(booking({ status: ["confirmed", "declined"] }), ["Removed Jo Bloggs. No reason recorded"]);
  assert.deepEqual(booking({ status: ["applied", "declined"] }), ["Didn't choose Jo Bloggs"]);
});

test("bookings, replies and releases", () => {
  assert.deepEqual(say("shift_applications", "insert", { status: "confirmed", response: "pending", override_reason: "Knows the site" }), ["Booked Jo Bloggs. Comment: Knows the site"]);
  // Booking someone again clears the old removal without mentioning it
  assert.deepEqual(booking({ status: ["declined", "confirmed"], removal_reason: ["sickness", null], response: ["accepted", "pending"] }), ["Booked Jo Bloggs"]);
  assert.deepEqual(booking({ response: ["pending", "accepted"], attendance_reply: [null, "yes"] }, { actor_id: "j" }), ["Jo Bloggs confirmed they're attending"]);
  assert.deepEqual(booking({ release_requested_at: [null, "x"], release_reason: [null, "sickness"], release_note: [null, "Flu"] }), ["Jo Bloggs asked to be released: Sickness. Flu"]);
  assert.deepEqual(booking({ release_requested_at: ["x", null], release_reason: ["sickness", null] }), ["Refused Jo Bloggs's request to be released"]);
  assert.deepEqual(booking({ status: ["confirmed", "withdrawn"] }), ["Released Jo Bloggs"]);
});

test("job details show before and after, in UK time", () => {
  assert.deepEqual(say("shifts", "update", { site_id: ["s1", "s2"], starts_at: ["2027-07-05T08:00:00Z", "2027-07-05T09:00:00Z"], hourly_rate: [12.5, null], check_call_mins: [0, 60] }), [
    "Site: Tesco → Asda", "Start: Mon 5 Jul 09:00 → Mon 5 Jul 10:00", "Pay rate: £12.50 → not set", "Check calls: off → every 60 minutes",
  ]);
  assert.deepEqual(say("shift_charges", "insert", { charge_rate: 20 }), ["Charge rate: £20.00"]);
});

test("timesheet corrections and approval", () => {
  assert.deepEqual(say("attendance", "insert", { clock_in_at: null, adjusted_in_at: "2027-01-04T09:00:00Z", adjusted_out_at: null, break_minutes: 0, adjust_reason: "Phone died" }), ["Corrected Jo Bloggs's hours: start 09:00. Reason: Phone died"]);
  assert.deepEqual(say("attendance", "insert", { clock_in_at: "2027-01-04T09:00:00Z", break_minutes: 0, adjust_reason: null }), ["Jo Bloggs clocked in at 09:00"]);
  assert.deepEqual(say("attendance", "update", { approved_at: [null, "x"], approved_by: [null, "m"] }), ["Approved Jo Bloggs's timesheet"]);
});

test("leaves out the system's own housekeeping", () => {
  assert.deepEqual(say("shifts", "update", { status: ["open", "filled"] }), []);
  assert.deepEqual(booking({ attendance_check_sent_at: [null, "x"] }, { actor_id: null }), []);
  assert.deepEqual(booking({ chase_count: [0, 1], last_chased_at: [null, "x"] }), []);
  assert.deepEqual(say("attendance", "update", { clock_in_photo_path: ["a", null] }), []);
});
