export type CheckCall = { due_at: string; made_at: string | null };

/** Minutes. Opens this long before it's due, and counts as missed this long after. Same as make_check_call() and cron-alerts. */
export const CHECK_CALL_WINDOW = 10;

export const CHECK_CALL_OPTIONS: [number, string][] = [
  [30, "Every 30 minutes"], [60, "Every hour"], [120, "Every 2 hours"], [180, "Every 3 hours"], [240, "Every 4 hours"],
];

/** The check call that can be made now (or was last due), and the one after it. Expects them in time order. */
export function currentCheckCall<T extends CheckCall>(calls: T[], now: number): { current?: T; next?: T } {
  const i = calls.findIndex((c) => Date.parse(c.due_at) > now + CHECK_CALL_WINDOW * 60000);
  return i === -1 ? { current: calls.at(-1) } : { current: calls[i - 1], next: calls[i] };
}

export const isMissed = (c: CheckCall, now: number) => !c.made_at && now > Date.parse(c.due_at) + CHECK_CALL_WINDOW * 60000;
export const isLate = (c: CheckCall) => !!c.made_at && Date.parse(c.made_at) > Date.parse(c.due_at) + CHECK_CALL_WINDOW * 60000;
