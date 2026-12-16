import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addClient, addSite } from "./actions";

export default async function ClientsPage() {
  await requireManager();
  const supabase = await createClient();
  const [{ data: clients }, { data: positions }] = await Promise.all([
    supabase.from("clients").select("id, name, contact_name, contact_phone, sites(id, name, address, postcode, clock_radius_m, latitude)").order("name"),
    supabase.from("positions").select("id, name").order("name"),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Clients and sites</h1>

      {(clients ?? []).map((c) => (
        <section key={c.id} className="card space-y-2">
          <h2 className="font-semibold">{c.name}</h2>
          {c.contact_name && <p className="text-sm text-slate-600">Contact: {c.contact_name} {c.contact_phone}</p>}
          <ul className="text-sm space-y-1">
            {(c.sites ?? []).map((s) => (
              <li key={s.id}>
                <b>{s.name}</b> · {s.address}, {s.postcode} · clock-in radius {s.clock_radius_m} m
                {!s.latitude && <span className="text-amber-600"> · location not found, check postcode</span>}
              </li>
            ))}
            {(c.sites ?? []).length === 0 && <li className="text-slate-500">No sites yet.</li>}
          </ul>
        </section>
      ))}

      <form action={addSite} className="card space-y-3">
        <h2 className="font-semibold">Add a site</h2>
        <p className="text-sm text-slate-600">Retail sites can be added quickly each week and reused later.</p>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="label">Client</label>
            <select name="client_id" required className="input">
              {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div><label className="label">Site name</label><input name="name" required className="input" placeholder="Co-op, Arthur Rd, Windsor" /></div>
          <div><label className="label">Address</label><input name="address" required className="input" /></div>
          <div><label className="label">Postcode</label><input name="postcode" required className="input" /></div>
          <div><label className="label">Clock-in radius (metres)</label><input name="clock_radius_m" type="number" defaultValue={200} className="input" /></div>
          <div>
            <label className="label">Usual role</label>
            <select name="default_position_id" className="input">
              <option value="">—</option>
              {(positions ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>
        <div><label className="label">Site instructions</label><textarea name="instructions" className="input" rows={2} /></div>
        <button className="btn" disabled={(clients ?? []).length === 0}>Add site</button>
      </form>

      <form action={addClient} className="card space-y-3">
        <h2 className="font-semibold">Add a client</h2>
        <div className="grid sm:grid-cols-4 gap-3">
          <div><label className="label">Client name</label><input name="name" required className="input" /></div>
          <div><label className="label">Contact name</label><input name="contact_name" className="input" /></div>
          <div><label className="label">Contact email</label><input name="contact_email" type="email" className="input" /></div>
          <div><label className="label">Contact phone</label><input name="contact_phone" className="input" /></div>
        </div>
        <button className="btn">Add client</button>
      </form>
    </div>
  );
}
