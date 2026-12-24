import type { SupabaseClient } from "@supabase/supabase-js";
import { londonDate } from "@/lib/time";

/** A named event at a client, such as a festival, covering all of its days. */
export type ClientEvent = { key: string; clientId: string; name: string; from: string; to: string };

/** Event names are typed by hand, so ignore capitals and extra spaces when matching. */
export const eventNameKey = (name: string | null) => (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const MAX_GAP_DAYS = 60;

/**
 * Every named event, newest first. Shifts are stored day by day, so days with the
 * same name at the same client are joined up. A long gap starts a new event, which
 * keeps this year's festival apart from last year's.
 */
export async function loadClientEvents(supabase: SupabaseClient): Promise<ClientEvent[]> {
  const events: ClientEvent[] = [];
  const latest = new Map<string, ClientEvent>();
  for (let page = 0; ; page++) {
    const { data, error } = await supabase.from("shifts").select("id, starts_at, event_name, sites!inner(client_id)")
      .not("event_name", "is", null).neq("status", "cancelled")
      .order("starts_at").order("id").range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    for (const s of data as unknown as { starts_at: string; event_name: string; sites: { client_id: string } }[]) {
      const name = eventNameKey(s.event_name), day = londonDate(s.starts_at), group = `${s.sites.client_id}|${name}`;
      if (!name) continue;
      const open = latest.get(group);
      if (open && Date.parse(day) - Date.parse(open.to) <= MAX_GAP_DAYS * 864e5) { open.to = day; continue; }
      const event = { key: `${day}|${name}`, clientId: s.sites.client_id, name: s.event_name.trim(), from: day, to: day };
      latest.set(group, event);
      events.push(event);
    }
    if (data.length < 1000) break;
  }
  return events.sort((a, b) => b.from.localeCompare(a.from) || a.name.localeCompare(b.name));
}

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const eventDates = (e: Pick<ClientEvent, "from" | "to">) => (e.from === e.to ? day(e.from) : `${day(e.from)} to ${day(e.to)}`);
