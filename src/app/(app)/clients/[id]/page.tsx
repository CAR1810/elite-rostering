import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import SiteFields from "@/components/SiteFields";
import { addSite, updateClient } from "../actions";

export default async function ClientDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireManager();
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: client }, { data: sites }, { data: positions }] = await Promise.all([
    supabase.from("clients").select("*").eq("id", id).maybeSingle(),
    supabase.from("sites").select("*, positions(name)").eq("client_id", id).order("active", { ascending: false }).order("name"),
    supabase.from("positions").select("id, name").order("name"),
  ]);
  if (!client) notFound();

  return (
    <div className="space-y-6">
      <Link href="/clients" className="block w-fit text-sm underline">← All clients</Link>
      <form action={updateClient.bind(null, id)} className="card space-y-3">
        <h1 className="text-xl font-semibold">{client.name}</h1>
        <div className="grid sm:grid-cols-4 gap-3">
          <div><label className="label">Client name</label><input name="name" required defaultValue={client.name} className="input" /></div>
          <div><label className="label">Contact name</label><input name="contact_name" defaultValue={client.contact_name ?? ""} className="input" /></div>
          <div><label className="label">Contact email</label><input name="contact_email" type="email" defaultValue={client.contact_email ?? ""} className="input" /></div>
          <div><label className="label">Contact phone</label><input name="contact_phone" defaultValue={client.contact_phone ?? ""} className="input" /></div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={client.active} /> Active client</label>
        <div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="attendance_emails" defaultChecked={client.attendance_emails} /> Email this client when staff clock in on site or say they&apos;re running late</label>
          {client.attendance_emails && !client.contact_email && <p className="text-sm text-amber-600">Add a contact email above, or nothing will be sent.</p>}
        </div>
        <button className="btn">Save client</button>
      </form>

      <section className="card space-y-3">
        <h2 className="font-semibold">Sites ({(sites ?? []).filter((s) => s.active).length})</h2>
        {(sites ?? []).length === 0 && <p className="text-sm text-slate-500">No sites yet. Add one below.</p>}
        <ul className="divide-y text-sm">
          {(sites ?? []).map((s) => (
            <li key={s.id} className={`py-2 flex flex-wrap items-center gap-2 ${s.active ? "" : "opacity-50"}`}>
              <div className="grow">
                <b>{s.name}</b>{!s.active && " (inactive)"}
                <div className="text-slate-600">{s.address}, {s.postcode} · radius {s.clock_radius_m} m{s.positions?.name ? ` · ${s.positions.name}` : ""}</div>
                {!s.latitude && <div className="text-amber-600">Location not found. Check the postcode.</div>}
              </div>
              <Link className="btn-secondary" href={`/clients/${id}/sites/${s.id}`}>Edit</Link>
            </li>
          ))}
        </ul>
      </section>

      <form action={addSite.bind(null, id)} className="card space-y-3">
        <h2 className="font-semibold">Add a site for {client.name}</h2>
        <SiteFields positions={positions ?? []} />
        <button className="btn">Add site</button>
      </form>
    </div>
  );
}
