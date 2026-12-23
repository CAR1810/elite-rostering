import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadReportPeople, REPORT_FIELDS } from "@/lib/staffReport";
import { addDays, londonDate } from "@/lib/time";
import ReportBuilder from "./ReportBuilder";

export default async function StaffReportPage({ searchParams }: { searchParams: Promise<{ client?: string; from?: string; to?: string }> }) {
  await requireManager();
  const sp = await searchParams;
  const today = londonDate(new Date());
  const isDate = (d?: string) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const from = isDate(sp.from) ? sp.from! : addDays(today, -28), to = isDate(sp.to) ? sp.to! : addDays(today, 28);
  const supabase = await createClient();
  const [people, { data: clients }] = await Promise.all([
    loadReportPeople(supabase),
    supabase.from("clients").select("id, name").order("name"),
  ]);
  const client = (clients ?? []).find((c) => c.id === sp.client);

  // Staff booked at the chosen client's sites between the dates
  let booked: Set<string> | null = null;
  if (client) {
    booked = new Set();
    for (let page = 0; ; page++) {
      const { data, error } = await supabase.from("shift_applications")
        .select("shift_id, profile_id, shifts!inner(starts_at, sites!inner(client_id))")
        .eq("status", "confirmed").eq("shifts.sites.client_id", client.id)
        .gte("shifts.starts_at", from).lt("shifts.starts_at", addDays(to, 1))
        .order("shift_id").order("profile_id").range(page * 1000, page * 1000 + 999);
      if (error) throw new Error(error.message);
      data.forEach((a) => booked!.add(a.profile_id));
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

      <form className="card grid sm:grid-cols-4 gap-3 items-end">
        <div>
          <label className="label" htmlFor="client">Show</label>
          <select id="client" name="client" defaultValue={client?.id ?? ""} className="input">
            <option value="">All active staff</option>
            {(clients ?? []).map((c) => <option key={c.id} value={c.id}>Staff booked at {c.name}</option>)}
          </select>
        </div>
        <div><label className="label" htmlFor="from">Shifts from</label><input id="from" type="date" name="from" defaultValue={from} className="input" /></div>
        <div><label className="label" htmlFor="to">Shifts to</label><input id="to" type="date" name="to" defaultValue={to} className="input" /></div>
        <button className="btn-secondary">Show staff</button>
      </form>

      {/* Only which details are missing goes to the page, not the details themselves */}
      <ReportBuilder
        key={`${client?.id ?? ""}${from}${to}`}
        clientName={client?.name ?? ""}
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
