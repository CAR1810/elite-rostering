type Vec = [number, number, number];
const G = 9.81;
const DIP = 0.6 * G;      // part-weightless on the way down
const IMPACT = 2.5 * G;   // hitting the ground
const IMPACT_MS = 1000;   // the impact comes this soon after the dip
const SETTLE_MS = 30000;  // then they stop moving within this long
const STILL_MS = 2000;
const TURN = Math.cos(Math.PI / 4); // and the phone ends up at least 45 degrees from how it was

const size = (v: Vec) => Math.hypot(...v);
const cosBetween = (a: Vec, b: Vec) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (size(a) * size(b) || 1);

/**
 * Feed it every accelerometer reading (gravity included, m/s²). True when it looks like a fall: a drop, a hard knock, then
 * lying still at a different angle. The angle is what tells it apart from running, which has drops and knocks too.
 * shortcut: limits are typical published ones, not measured on our phones. Adjust after trying real falls and a real shift.
 */
export function fallDetector() {
  let last = -Infinity, dipAt = -Infinity, impactAt = -Infinity, stillSince = 0;
  let posture: Vec = [0, 0, 0], before: Vec = [0, 0, 0], sum: Vec = [0, 0, 0];

  return (v: Vec, t: number): boolean => {
    const dt = t - last;
    last = t;
    if (dt > 1000) { // just started, or the phone stopped sending readings: begin again
      posture = v;
      dipAt = impactAt = -Infinity;
      return false;
    }
    const g = size(v);
    const waiting = t - impactAt <= SETTLE_MS;
    if (g < DIP) {
      if (!waiting && t - dipAt > IMPACT_MS) before = posture;
      dipAt = t;
    } else if (g > IMPACT && t - dipAt <= IMPACT_MS) {
      impactAt = stillSince = t;
      sum = [0, 0, 0];
      return false;
    }
    // How the phone usually sits, averaged over about 2 seconds
    const k = Math.min(1, dt / 2000);
    posture = posture.map((p, i) => p + (v[i] - p) * k) as Vec;
    if (!waiting) return false;

    if (Math.abs(g - G) > 0.2 * G) { stillSince = t; sum = [0, 0, 0]; return false; }
    sum = sum.map((s, i) => s + v[i]) as Vec;
    if (t - stillSince < STILL_MS) return false;
    impactAt = -Infinity; // settled: either a fall, or they're upright again
    return cosBetween(before, sum) < TURN;
  };
}
