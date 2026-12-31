import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { removalText } from "@/lib/removal";
import { seenText } from "@/lib/seen";
import { fmtDay, fmtTime } from "@/lib/time";

type Person = { id: string; first_name: string; last_name: string; user_id?: string | null } | null;
const name = (p: Person) => (p ? `${p.first_name} ${p.last_name}` : "Unknown");
const when = (d: string) => `${fmtDay(d)} ${fmtTime(d)}`;

const RESPONSE: Record<string, { text: string; cls: string }> = {
  applied: { text: "Applied", cls: "text-blue-700" },
  confirmed: { text: "Booked", cls: "text-green-700 font-medium" },
  declined: { text: "Not chosen", cls: "text-slate-500" },
  withdrawn: { text: "Withdrew", cls: "text-amber-700" },
};

export default async function InvitationsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireManager();
  const { tab = "offers" } = await searchParams;
  const supabase = await createClient();

  const [{ data: invites }, { data: offers }, { data: apps }] = await Promise.all([
    supabase.from("sign_in_invites")
      .select("id, sent_at, error, method, staff:profiles!sign_in_invites_profile_id_fkey(id, first_name, last_name, user_id), sender:profiles!sign_in_invites_sent_by_fkey(id, first_name, last_name)")
      .order("sent_at", { ascending: false }).limit(300),
    supabase.from("shift_offers")
      .select("shift_id, profile_id, sent_at, seen_at, seen_tracked, override_reason, distance_miles, profiles!shift_offers_profile_id_fkey(id, first_name, last_name), shifts(id, starts_at, ends_at, status, sites(name, clients(name)), positions(name))")
      .order("sent_at", { ascending: false }).limit(500),
    supabase.from("shift_applications").select("shift_id, profile_id, status, decided_at, assigned_manually, removal_reason, removal_note"),
  ]);
  const appBy = new Map((apps ?? []).map((a) => [`${a.shift_id}:${a.profile_id}`, a]));

  const tabCls = (t: string) => `tab ${tab === t ? "tab-on" : ""}`;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Invitations</h1>
      <div className="flex gap-2 text-sm">
        <Link href="/invitations?tab=offers" className={tabCls("offers")}>Shift offers ({offers?.length ?? 0})</Link>
        <Link href="/invitations?tab=signin" className={tabCls("signin")}>Sign-in invites ({invites?.length ?? 0})</Link>
      </div>

      {tab === "signin" ? (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left">
              <tr><th className="p-3">Staff member</th><th className="p-3">Sent</th><th className="p-3">Sent by</th><th className="p-3">Result</th><th className="p-3">Signed in yet?</th></tr>
            </thead>
            <tbody>
              {(invites ?? []).map((i) => {
                const staff = i.staff as unknown as Person;
                return (
                  <tr key={i.id} className="border-t">
                    <td className="p-3">{staff ? <Link className="underline" href={`/staff/${staff.id}`}>{name(staff)}</Link> : "Unknown"}</td>
                    <td className="p-3">{when(i.sent_at)}</td>
                    <td className="p-3">{name(i.sender as unknown as Person)}</td>
                    <td className="p-3">{i.error ? <span className="text-red-600">Failed: {i.error}</span> : i.method === "link" ? <span className="text-green-700">Password link created</span> : <span className="text-green-700">Email sent</span>}</td>
                    <td className="p-3">{staff?.user_id ? <span className="text-green-700">Yes</span> : <span className="text-amber-700">Not yet</span>}</td>
                  </tr>
                );
              })}
              {!invites?.length && <tr><td colSpan={5} className="p-3 text-slate-500">No sign-in invites yet. Create an invite link from a staff member&apos;s record.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left">
              <tr><th className="p-3">Sent</th><th className="p-3">Staff member</th><th className="p-3">Shift</th><th className="p-3">Site</th><th className="p-3">Seen</th><th className="p-3">Response</th></tr>
            </thead>
            <tbody>
              {(offers ?? []).map((o) => {
                const s = o.shifts as unknown as { id: string; starts_at: string; ends_at: string; status: string; sites: { name: string; clients: { name: string } | null } | null; positions: { name: string } | null } | null;
                const a = appBy.get(`${o.shift_id}:${o.profile_id}`);
                const removed = a?.status === "declined" ? removalText(a.removal_reason, a.removal_note) : null;
                const r = removed ? { text: `Removed (${removed})`, cls: "text-red-700" } : a ? RESPONSE[a.status] : null;
                const seen = seenText(o, a);
                return (
                  <tr key={`${o.shift_id}:${o.profile_id}`} className="border-t">
                    <td className="p-3">{when(o.sent_at)}</td>
                    <td className="p-3"><Link className="underline" href={`/staff/${o.profile_id}`}>{name(o.profiles as unknown as Person)}</Link>{o.distance_miles != null && <span className="text-xs text-slate-500"> · {Number(o.distance_miles)} mi</span>}{o.override_reason && <div className="text-xs text-amber-700">Override: {o.override_reason}</div>}</td>
                    <td className="p-3">{s ? <Link className="underline" href={`/shifts/${s.id}`}>{fmtDay(s.starts_at)} {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)}</Link> : "Deleted"}{s?.positions && <span className="text-slate-500"> · {s.positions.name}</span>}{s?.status === "cancelled" && <span className="text-red-600"> (cancelled)</span>}</td>
                    <td className="p-3">{s?.sites?.name}{s?.sites?.clients && <span className="text-slate-500"> · {s.sites.clients.name}</span>}</td>
                    <td className="p-3">{seen ? <span className={seen.cls}>{seen.text}</span> : <span className="text-slate-500">Not known</span>}</td>
                    <td className="p-3">{r ? <span className={r.cls}>{r.text}{a?.assigned_manually ? " (assigned by manager)" : ""}</span> : <span className="text-slate-500">No response</span>}</td>
                  </tr>
                );
              })}
              {!offers?.length && <tr><td colSpan={6} className="p-3 text-slate-500">No shift offers sent yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
