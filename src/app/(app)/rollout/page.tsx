import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtDay } from "@/lib/time";
import { identityDone, profileSteps } from "@/lib/vetting";
import InviteLinks from "./InviteLinks";
import { nudge } from "./actions";

type Stage = "not_invited" | "invited" | "expired" | "joined";
const STAGE: Record<Stage, { text: string; cls: string }> = {
  not_invited: { text: "Not invited", cls: "text-slate-500" },
  invited: { text: "Invited, not joined yet", cls: "text-amber-700" },
  expired: { text: "Link expired, not joined", cls: "text-red-600" },
  joined: { text: "Joined", cls: "text-green-700" },
};

export default async function RolloutPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireManager();
  const { show = "all" } = await searchParams;
  const supabase = await createClient();
  const [{ data: staff }, { data: links }, { data: bankIds }] = await Promise.all([
    supabase.from("profiles")
      .select("id, first_name, last_name, role, phone, user_id, photo_path, date_of_birth, push_subscriptions(id), sia_licences!sia_licences_profile_id_fkey(id), vetting_files!vetting_files_profile_id_fkey(id_document_paths, proof_of_address_paths, rtw_document_paths, rtw_share_code, declaration_signed_on), address_history(from_date, to_date), history_entries(kind, from_date, to_date, gap_explanation), staff_certificates(id), staff_identity(ni_number, nok_name, nok_phone)")
      .eq("active", true).order("last_name"),
    supabase.from("password_links").select("profile_id, created_at, expires_at, used_at").order("created_at", { ascending: false }),
    supabase.rpc("staff_with_bank"),
  ]);
  const banked = new Set(((bankIds ?? []) as { profile_id: string }[]).map((b) => b.profile_id));
  const lastLink = new Map<string, { created_at: string; expires_at: string; used_at: string | null }>();
  for (const l of links ?? []) if (!lastLink.has(l.profile_id)) lastLink.set(l.profile_id, l);
  const now = Date.now();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const people = (staff ?? []).map((s: any) => {
    const v = Array.isArray(s.vetting_files) ? s.vetting_files[0] : s.vetting_files;
    const prof = profileSteps({
      profile: s, siaCount: (s.sia_licences ?? []).length, addresses: s.address_history ?? [], history: s.history_entries ?? [],
      idDocs: (v?.id_document_paths ?? []).length, addressDocs: (v?.proof_of_address_paths ?? []).length,
      rtwDocs: (v?.rtw_document_paths ?? []).length, shareCode: v?.rtw_share_code ?? null,
      certCount: (s.staff_certificates ?? []).length, hasBank: banked.has(s.id), hasIdentity: identityDone([s.staff_identity].flat()[0]), declarationSignedOn: v?.declaration_signed_on ?? null,
    });
    const link = lastLink.get(s.id);
    const stage: Stage = s.user_id ? "joined" : !link ? "not_invited" : Date.parse(link.expires_at) < now ? "expired" : "invited";
    return { ...s, prof, link, stage, push: (s.push_subscriptions ?? []).length > 0 };
  });

  const total = people.length;
  const joined = people.filter((p) => p.stage === "joined");
  const groups = {
    all: people,
    not_invited: people.filter((p) => p.stage === "not_invited"),
    waiting: people.filter((p) => p.stage === "invited" || p.stage === "expired"),
    no_push: joined.filter((p) => !p.push),
    incomplete: joined.filter((p) => p.prof.done < p.prof.total),
    ready: joined.filter((p) => p.push && p.prof.done === p.prof.total),
  };
  const rows = groups[show as keyof typeof groups] ?? people;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const tabs: [keyof typeof groups, string][] = [
    ["all", `Everyone (${total})`], ["not_invited", `Not invited (${groups.not_invited.length})`],
    ["waiting", `Invited, not joined (${groups.waiting.length})`], ["no_push", `Notifications off (${groups.no_push.length})`],
    ["incomplete", `Profile not finished (${groups.incomplete.length})`], ["ready", `Fully set up (${groups.ready.length})`],
  ];

  const Step = ({ label, n, tone }: { label: string; n: number; tone: string }) => (
    <div className="card">
      <div className="text-sm text-slate-600">{label}</div>
      <div className={`text-2xl font-semibold ${tone}`}>{n}<span className="text-sm text-slate-500 font-normal"> / {total} ({pct(n)}%)</span></div>
      <div className="h-1.5 bg-slate-100 rounded mt-2"><div className="h-1.5 bg-slate-900 rounded" style={{ width: `${pct(n)}%` }} /></div>
    </div>
  );

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Rollout</h1>
      <p className="text-sm text-slate-600 max-w-3xl">Track everyone moving over from Ubeya. Invite people in batches, then chase anyone who hasn&apos;t joined, turned on notifications or finished their profile. Hand out the <a href="/quick-start" className="underline">quick-start sheet</a> too.</p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Step label="Invited" n={total - groups.not_invited.length} tone="" />
        <Step label="Joined" n={joined.length} tone="text-green-700" />
        <Step label="Notifications on" n={joined.length - groups.no_push.length} tone="text-green-700" />
        <Step label="Profile finished" n={joined.length - groups.incomplete.length} tone="text-green-700" />
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {tabs.map(([k, label]) => (
          <Link key={k} href={`/rollout?show=${k}`} className={`px-3 py-1.5 rounded ${show === k ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{label}</Link>
        ))}
      </div>

      {(show === "no_push" || show === "incomplete") && rows.length > 0 && (
        <form action={nudge} className="card flex flex-wrap items-center gap-3 text-sm bg-amber-50 border-amber-300">
          <input type="hidden" name="kind" value={show === "no_push" ? "push" : "profile"} />
          {rows.map((p) => <input key={p.id} type="hidden" name="ids" value={p.id} />)}
          <span className="grow">{show === "no_push" ? "Send these staff a reminder to turn on notifications." : "Send these staff a reminder to finish their profile."} It arrives as a message in the app.</span>
          <button className="btn-secondary">Remind {rows.length} staff</button>
        </form>
      )}

      <InviteLinks>
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left">
              <tr>
                <th className="p-2 w-8"></th><th className="p-2">Name</th><th className="p-2">Phone</th><th className="p-2">Status</th>
                <th className="p-2">Notifications</th><th className="p-2">Profile</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="p-2"><input type="checkbox" name="ids" value={p.id} defaultChecked={show === "not_invited" || (show === "waiting" && p.stage === "expired")} /></td>
                  <td className="p-2"><Link className="underline" href={`/staff/${p.id}`}>{p.first_name} {p.last_name}</Link>{p.role !== "officer" && <span className="ml-2 text-xs bg-slate-100 rounded px-1">{p.role}</span>}</td>
                  <td className="p-2">{p.phone ?? <span className="text-amber-700">none</span>}</td>
                  <td className={`p-2 ${STAGE[p.stage as Stage].cls}`}>
                    {STAGE[p.stage as Stage].text}
                    {p.link && p.stage !== "joined" && <div className="text-xs text-slate-500">Last link {fmtDay(p.link.created_at)}</div>}
                  </td>
                  <td className="p-2">{p.stage !== "joined" ? "–" : p.push ? <span className="text-green-700">On</span> : <span className="text-amber-700">Off</span>}</td>
                  <td className="p-2"><span className={p.prof.done === p.prof.total ? "text-green-700" : "text-amber-700"}>{p.prof.done}/{p.prof.total}</span></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} className="p-3 text-slate-500">Nobody here.</td></tr>}
            </tbody>
          </table>
        </div>
      </InviteLinks>
    </div>
  );
}
