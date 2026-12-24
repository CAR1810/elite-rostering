import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import Avatar from "@/components/Avatar";
import { identityDone, profileSteps } from "@/lib/vetting";

const STATUS_LABEL: Record<string, string> = {
  not_started: "Not started", in_progress: "In progress", conditional: "Conditional", complete: "Complete", failed: "Failed",
};

const STATUS_PILL: Record<string, string> = { complete: "pill-green", conditional: "pill-amber", in_progress: "", not_started: "", failed: "pill-red" };

function expiryBadge(date: string | null) {
  if (!date) return <span className="text-red-600">None</span>;
  const days = Math.round((Date.parse(date) - Date.now()) / 864e5);
  const text = new Date(date).toLocaleDateString("en-GB");
  if (days < 0) return <span className="text-red-600 font-medium">Expired {text}</span>;
  if (days <= 90) return <span className="text-amber-700 font-medium">{text} ({days} days)</span>;
  return <span>{text}</span>;
}

export default async function StaffPage() {
  await requireManager();
  const supabase = await createClient();
  const { data: staff } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, role, phone, active, photo_path, date_of_birth, profile_positions(positions(name)), sia_licences!sia_licences_profile_id_fkey(expires_on), vetting_files!vetting_files_profile_id_fkey(status, id_document_paths, proof_of_address_paths, rtw_document_paths, rtw_share_code, declaration_signed_on), address_history(from_date, to_date), history_entries(kind, from_date, to_date, gap_explanation), staff_certificates(id), staff_identity(ni_number, nok_name, nok_phone)")
    .order("last_name");
  const { data: bankIds } = await supabase.rpc("staff_with_bank");
  const banked = new Set(((bankIds ?? []) as { profile_id: string }[]).map((b) => b.profile_id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Staff</h1>
        <div className="flex flex-wrap justify-end gap-2"><Link href="/staff/import" className="btn-secondary">Import from spreadsheet</Link><Link href="/staff/new" className="btn">Add staff member</Link></div>
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left">
            <tr>
              <th className="p-3">Name</th><th className="p-3">Roles</th><th className="p-3">Phone</th>
              <th className="p-3">SIA expiry</th><th className="p-3">Profile</th><th className="p-3">BS 7858</th>
            </tr>
          </thead>
          <tbody>
            {(staff ?? []).map((s) => {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const positions = (s.profile_positions as any[]).map((p) => p.positions?.name).join(", ");
              const latest = (s.sia_licences as { expires_on: string }[]).map((l) => l.expires_on).sort().at(-1) ?? null;
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const vf: any = s.vetting_files;
              const v = Array.isArray(vf) ? vf[0] : vf;
              const status = v?.status ?? "not_started";
              const prof = profileSteps({
                profile: s, siaCount: (s.sia_licences ?? []).length, addresses: s.address_history ?? [], history: s.history_entries ?? [],
                idDocs: (v?.id_document_paths ?? []).length, addressDocs: (v?.proof_of_address_paths ?? []).length,
                rtwDocs: (v?.rtw_document_paths ?? []).length, shareCode: v?.rtw_share_code ?? null,
                certCount: (s.staff_certificates ?? []).length, hasBank: banked.has(s.id),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                hasIdentity: identityDone([s.staff_identity as any].flat()[0]), declarationSignedOn: v?.declaration_signed_on ?? null,
              });
              return (
                <tr key={s.id} className={`border-t ${s.active ? "" : "opacity-50"}`}>
                  <td className="px-3 py-2"><span className="flex items-center gap-2.5"><Avatar p={s} /><Link className="underline font-medium whitespace-nowrap" href={`/staff/${s.id}`}>{s.first_name} {s.last_name}</Link>{s.role !== "officer" && <span className="pill">{s.role}</span>}</span></td>
                  <td className="p-3">{positions || "—"}</td>
                  <td className="p-3 whitespace-nowrap">{s.phone ?? "—"}</td>
                  <td className="p-3">{expiryBadge(latest)}</td>
                  <td className="p-3"><Link href={`/staff/${s.id}`} className="flex items-center gap-2 text-slate-600"><span aria-hidden className="h-1.5 w-14 rounded-full bg-slate-200"><span className={`block h-full rounded-full ${prof.done === prof.total ? "bg-green-600" : "bg-slate-500"}`} style={{ width: `${(prof.done / prof.total) * 100}%` }} /></span>{prof.done}/{prof.total}</Link></td>
                  <td className="p-3"><span className={`pill ${STATUS_PILL[status]}`}>{STATUS_LABEL[status]}</span></td>
                </tr>
              );
            })}
            {(staff ?? []).length === 0 && (
              <tr><td className="p-6 text-slate-500" colSpan={6}>No staff yet. Add your first staff member.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
