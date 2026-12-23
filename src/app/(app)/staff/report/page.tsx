import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadReportPeople, REPORT_FIELDS } from "@/lib/staffReport";
import { eventNameKey, loadClientEvents } from "@/lib/events";
import { addDays, londonDate, londonToUtc } from "@/lib/time";
import ReportBuilder from "./ReportBuilder";
import ReportFilter from "./ReportFilter";

export default async function StaffReportPage({ searchParams }: { searchParams: Promise<{ client?: string; event?: string; from?: string; to?: string }> }) {
  await requireManager();
  const sp = await searchParams;
  const today = londonDate(new Date());
  const isDate = (d?: string) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const from = isDate(sp.from) ? sp.from! : addDays(today, -28), to = isDate(sp.to) ? sp.to! : addDays(today, 28);
  const supabase = await createClient();
  const [people, { data: clients }, events] = await Promise.all([
    loadReportPeople(supabase),
    supabase.from("clients").select("id, name").order("name"),
    loadClientEvents(supabase),
  ]);
  const client = (clients ?? []).find((c) => c.id === sp.client);
  const event = client && events.find((e) => e.clientId === client.id && e.key === sp.event);
  const filterKey = `${client?.id ?? ""}${event?.key ?? ""}${from}${to}`;

  // Staff booked on the chosen event, or on any of the client's shifts between the dates
  let booked: Set<string> | null = null;
  if (client) {
    booked = new Set();
    const first = londonToUtc(event?.from ?? from, "00:00").toISOString(), end = londonToUtc(addDays(event?.to ?? to, 1), "00:00").toISOString();
    for (let page = 0; ; page++) {
      const { data, error } = await supabase.from("shift_applications")
        .select("shift_id, profile_id, shifts!inner(starts_at, status, event_name, sites!inner(client_id))")
        .eq("status", "confirmed").neq("shifts.status", "cancelled").eq("shifts.sites.client_id", client.id)
        .gte("shifts.starts_at", first).lt("shifts.starts_at", end)
        .order("shift_id").order("profile_id").range(page * 1000, page * 1000 + 999);
      if (error) throw new Error(error.message);
      for (const a of data as unknown as { profile_id: string; shifts: { event_name: string | null } }[]) {
        if (!event || eventNameKey(a.shifts.event_name) === eventNameKey(event.name)) booked.add(a.profile_id);
      }
      if (data.length < 1000) break;
    }
  }
  const shown = people.filter((p) => (booked ? booked.has(p.id) : p.active));

  return (
    <div className="space-y-4">
      <Link href="/staff" className="text-sm underline">← Staff</Link>
      <div>
        <h1 className="text-2xl font-semibold">Staff information report</h1>
        <p className="text-sm text-slate-600 max-w-3xl">For when a client asks for details of the staff working for them. Choose the people, tick the details the client needs, then download.</p>
      </div>

      <ReportFilter key={`filter-${filterKey}`} clients={clients ?? []} events={events} client={client?.id ?? ""} event={event?.key ?? ""} from={from} to={to} />

      {/* Only which details are missing goes to the page, not the details themselves */}
      <ReportBuilder
        key={filterKey}
        clientName={client?.name ?? ""}
        eventName={event?.name ?? ""}
        clientNames={(clients ?? []).map((c) => c.name)}
        preselect={Boolean(client)}
        people={shown.map((p) => ({
          id: p.id, name: p.name, roles: p.values.roles, siaExpired: p.siaExpired,
          missing: REPORT_FIELDS.filter((f) => !p.values[f.key]).map((f) => f.key),
        }))}
      />
    </div>
  );
}
