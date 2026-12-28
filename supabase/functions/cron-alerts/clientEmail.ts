// Plain-text emails to a client about one officer. Never include the officer's phone number or their
// lateness note: the note can hold private or health details.
export type ClientEmailRow = {
  first_name: string; last_name: string; site: string; contact_name: string | null; starts_at: Date;
  clock_in_at?: Date; attendance_late_mins?: number;
};

const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleString("en-GB", { timeZone: "Europe/London", ...opts });
const time = (d: Date) => fmt(d, { hour: "2-digit", minute: "2-digit" });

export function clientEmail(kind: "clockin" | "late", r: ClientEmailRow) {
  const who = `${r.first_name} ${r.last_name}`.trim();
  const shift = `${fmt(r.starts_at, { weekday: "long", day: "numeric", month: "long" })}, ${time(r.starts_at)} start`;
  const line = kind === "clockin"
    ? `${who} clocked in at ${r.site} at ${time(r.clock_in_at!)}.`
    : `${who} is running about ${r.attendance_late_mins} minutes late for ${r.site}. We expect them at around ${time(new Date(r.starts_at.getTime() + r.attendance_late_mins! * 60000))}.`;
  return {
    subject: kind === "clockin" ? `${who} is on site at ${r.site}` : `${who} is running late for ${r.site}`,
    text: `Hello${r.contact_name ? ` ${r.contact_name}` : ""},\n\n${line}\n\nShift: ${shift}\n\nElite Support Services`,
  };
}
