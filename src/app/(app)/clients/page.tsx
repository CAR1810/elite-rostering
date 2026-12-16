import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addClient } from "./actions";

export default async function ClientsPage() {
  await requireManager();
  const supabase = await createClient();
  const { data: clients } = await supabase.from("clients").select("id, name, contact_name, contact_phone, active, sites(id, active)").order("name");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Clients</h1>
      <div className="card p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left"><tr><th className="p-3">Client</th><th className="p-3">Contact</th><th className="p-3">Sites</th></tr></thead>
          <tbody>
            {(clients ?? []).map((c) => (
              <tr key={c.id} className={`border-t ${c.active ? "" : "opacity-50"}`}>
                <td className="p-3"><Link className="underline font-medium" href={`/clients/${c.id}`}>{c.name}</Link></td>
                <td className="p-3">{c.contact_name ?? "—"} {c.contact_phone}</td>
                <td className="p-3">{(c.sites ?? []).filter((s) => s.active).length}</td>
              </tr>
            ))}
            {(clients ?? []).length === 0 && <tr><td colSpan={3} className="p-6 text-slate-500">No clients yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <form action={addClient} className="card space-y-3">
        <h2 className="font-semibold">Add a client</h2>
        <div className="grid sm:grid-cols-4 gap-3">
          <div><label className="label">Client name</label><input name="name" required className="input" /></div>
          <div><label className="label">Contact name</label><input name="contact_name" className="input" /></div>
          <div><label className="label">Contact email</label><input name="contact_email" type="email" className="input" /></div>
          <div><label className="label">Contact phone</label><input name="contact_phone" className="input" /></div>
        </div>
        <button className="btn">Add client and its sites</button>
      </form>
    </div>
  );
}
