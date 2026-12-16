import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const STATUS_LABEL: Record<string, string> = {
  not_started: "Not started", in_progress: "In progress", conditional: "Conditional", complete: "Complete", failed: "Failed",
};

function expiryBadge(date: string | null) {
  if (!date) return <span className="text-red-600">None</span>;
  const days = Math.round((Date.parse(date) - Date.now()) / 864e5);
  const text = new Date(date).toLocaleDateString("en-GB");
  if (days < 0) return <span className="text-red-600 font-medium">Expired {text}</span>;
  if (days <= 90) return <span className="text-amber-600 font-medium">{text} ({days} days)</span>;
  return <span>{text}</span>;
}

export default async function StaffPage() {
  await requireManager();
  const supabase = await createClient();
  const { data: staff } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, role, phone, active, profile_positions(positions(name)), sia_licences(expires_on), vetting_files(status)")
    .order("last_name");

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Staff</h1>
        <Link href="/staff/new" className="btn">Add staff member</Link>
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left">
            <tr>
              <th className="p-3">Name</th><th className="p-3">Roles</th><th className="p-3">Phone</th>
              <th className="p-3">SIA expiry</th><th className="p-3">BS 7858</th>
            </tr>
          </thead>
          <tbody>
            {(staff ?? []).map((s) => {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const positions = (s.profile_positions as any[]).map((p) => p.positions?.name).join(", ");
              const latest = (s.sia_licences as { expires_on: string }[]).map((l) => l.expires_on).sort().at(-1) ?? null;
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const vf: any = s.vetting_files;
              const status = (Array.isArray(vf) ? vf[0]?.status : vf?.status) ?? "not_started";
              return (
                <tr key={s.id} className={`border-t ${s.active ? "" : "opacity-50"}`}>
                  <td className="p-3"><Link className="underline" href={`/staff/${s.id}`}>{s.first_name} {s.last_name}</Link>{s.role !== "officer" && <span className="ml-2 text-xs bg-slate-100 rounded px-1">{s.role}</span>}</td>
                  <td className="p-3">{positions || "—"}</td>
                  <td className="p-3">{s.phone ?? "—"}</td>
                  <td className="p-3">{expiryBadge(latest)}</td>
                  <td className="p-3">{STATUS_LABEL[status]}</td>
                </tr>
              );
            })}
            {(staff ?? []).length === 0 && (
              <tr><td className="p-6 text-slate-500" colSpan={5}>No staff yet. Add your first staff member.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
