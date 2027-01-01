// Run with: npx tsx --test src/lib/fall.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { fallDetector } from "./fall";

type V = [number, number, number];
const up: V = [0, 9.8, 0], flat: V = [0.5, 0.5, 9.7];
/** Plays [seconds, reading] steps at 50 readings a second and says whether any of them looked like a fall. */
function play(steps: [number, V | ((s: number) => V)][]) {
  const fell = fallDetector();
  let t = 0, hit = false;
  for (const [secs, v] of steps) for (let i = 0; i < secs * 50; i++, t += 20) hit = fell(typeof v === "function" ? v(i / 50) : v, t) || hit;
  return hit;
}
const drop: [number, V] = [0.3, [0, 3, 1]], knock: [number, V] = [0.06, [5, 20, 25]];
const run = (s: number): V => [0, 9.8 + 19 * Math.sin(s * 2 * Math.PI * 2.7), 0];

test("upright, drop, knock, lying still", () => assert.equal(play([[5, up], drop, knock, [3, flat]]), true));
test("still moving for a while after hitting the ground", () =>
  assert.equal(play([[5, up], drop, knock, [12, (s) => [Math.sin(s * 9) * 8, 6, 8]], [3, flat]]), true));
test("knocked down, then hit again on the ground", () =>
  assert.equal(play([[5, up], drop, knock, [1, flat], [0.1, [0, 2, 2]], knock, [3, flat]]), true));
test("running, then standing still", () => assert.equal(play([[3, up], [40, run], [5, up]]), false));
test("stumble, but still upright", () => assert.equal(play([[5, up], drop, knock, [5, up]]), false));
test("sitting down", () => assert.equal(play([[5, up], [0.3, [0, 7, 2]], [0.1, [0, 12, 9]], [5, flat]]), false));
test("readings stop and start again", () => {
  const fell = fallDetector();
  for (let t = 0; t < 3000; t += 20) fell(up, t);
  for (let t = 3000; t < 3300; t += 20) fell([0, 1, 0], t);
  let hit = false;
  for (let t = 9000; t < 14000; t += 20) hit = fell(flat, t) || hit;
  assert.equal(hit, false);
});
