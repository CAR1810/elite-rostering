// Run: npx -y tsx src/lib/offers.test.ts
import assert from "node:assert/strict";
import { planOffer, type OfferCell } from "./offers";

const cell = (shiftId: string, over: Partial<OfferCell> = {}): OfferCell => ({ shiftId, miles: 5, issues: [], offered: false, ...over });
const plan = (cells: OfferCell[], radius: number | null = 25, unknown = true) => planOffer({ id: "p", name: "P", hasPush: true, cells }, radius, unknown);
const sent = (p: ReturnType<typeof plan>) => p.send.map((c) => c.shiftId).join();

// Meets the rules for some: only those are sent, with no override
const some = plan([cell("a"), cell("b", { issues: ["Unavailable"] }), cell("c")]);
assert.equal(sent(some), "a,c");
assert.equal(some.needsOverride, false);

// Meets the rules for none: all are sent, but only with an override
const none = plan([cell("a", { issues: ["No SIA"] }), cell("b", { issues: ["No SIA"] })]);
assert.equal(sent(none), "a,b");
assert.equal(none.needsOverride, true);

// Already offered is never sent again, and alone doesn't ask for an override
assert.equal(sent(plan([cell("a", { offered: true }), cell("b")])), "b");
const all = plan([cell("a", { offered: true })]);
assert.deepEqual([all.send.length, all.needsOverride, all.offered], [0, false, 1]);

// Sent everything they can work: the one they can't work isn't then pushed on them
assert.equal(plan([cell("a", { offered: true }), cell("b", { issues: ["Unavailable"] })]).send.length, 0);
// Offered with an override before: new shifts can still be offered with another
assert.equal(plan([cell("a", { offered: true, issues: ["No SIA"] }), cell("b", { issues: ["No SIA"] })]).needsOverride, true);

// Distance is judged shift by shift; unknown distance follows the tick box
const far = [cell("a", { miles: 25 }), cell("b", { miles: 25.1 }), cell("c", { miles: null })];
assert.equal(sent(plan(far)), "a,c");
assert.equal(sent(plan(far, 25, false)), "a");
assert.equal(sent(plan(far, null, false)), "a,b,c");
console.log("offers ok");
