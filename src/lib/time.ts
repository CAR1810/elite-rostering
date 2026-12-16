// All times are shown and entered in UK time (Europe/London), stored as UTC.
const TZ = "Europe/London";

/** Offset of London from UTC, in minutes, at a given instant. */
function londonOffset(at: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, timeZoneName: "shortOffset" }).formatToParts(at);
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = name.match(/GMT([+-]\d+)(?::(\d+))?/);
  return m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] ?? 0) : 0;
}

/** "2026-12-20" + "14:00" in London time -> UTC Date */
export function londonToUtc(date: string, time: string) {
  const guess = new Date(`${date}T${time}:00Z`);
  return new Date(guess.getTime() - londonOffset(guess) * 60000);
}

export const fmtDay = (d: string | Date) =>
  new Date(d).toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
export const fmtTime = (d: string | Date) =>
  new Date(d).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
export const londonDate = (d: string | Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(d)); // YYYY-MM-DD

/** Monday of the week containing the given YYYY-MM-DD (or today). */
export function weekStart(date?: string) {
  const d = new Date(`${date ?? londonDate(new Date())}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const hoursBetween = (a: string | Date, b: string | Date) =>
  (new Date(b).getTime() - new Date(a).getTime()) / 36e5;
