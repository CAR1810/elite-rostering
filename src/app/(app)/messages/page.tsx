import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime } from "@/lib/time";
import Avatar from "@/components/Avatar";
import AutoRefresh from "@/components/AutoRefresh";
import { sendNew } from "./actions";

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  await requireManager();
  const { sent } = await searchParams;
  const supabase = await createClient();
  const [{ data: msgs }, { data: staff }] = await Promise.all([
    supabase.from("messages").select("profile_id, sender_id, body, created_at, read_at").order("created_at", { ascending: false }).limit(2000),
    supabase.from("profiles").select("id, first_name, last_name, role").eq("active", true).order("last_name"),
  ]);
  const nameOf = new Map((staff ?? []).map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  const personOf = new Map((staff ?? []).map((p) => [p.id, p]));
  const threads = new Map<string, { last: NonNullable<typeof msgs>[number]; unread: number }>();
  for (const m of msgs ?? []) {
    const t = threads.get(m.profile_id) ?? { last: m, unread: 0 };
    if (m.sender_id === m.profile_id && !m.read_at) t.unread++;
    threads.set(m.profile_id, t);
  }
  const list = [...threads.entries()].sort((a, b) => (b[1].unread ? 1 : 0) - (a[1].unread ? 1 : 0) || b[1].last.created_at.localeCompare(a[1].last.created_at));

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={20} />
      <h1 className="text-2xl font-semibold">Messages</h1>
      {sent && <p className="card text-sm bg-green-50 border-green-300">Message sent to {sent} staff.</p>}

      <section className="card p-0 divide-y overflow-hidden">
        {list.map(([pid, t]) => (
          <Link key={pid} href={`/messages/${pid}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 text-sm transition-colors">
            <Avatar p={personOf.get(pid) ?? {}} className="w-9 h-9 text-xs" />
            <div className="min-w-0 grow">
              <div className={t.unread ? "font-semibold" : ""}>{nameOf.get(pid) ?? "Former staff member"}</div>
              <div className="text-slate-600 truncate">{t.last.sender_id === pid ? "" : "You: "}{t.last.body}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-xs text-slate-500">{fmtDay(t.last.created_at)} {fmtTime(t.last.created_at)}</div>
              {t.unread > 0 && <span className="inline-block mt-1 rounded-full bg-red-600 text-white text-xs px-2">{t.unread}</span>}
            </div>
          </Link>
        ))}
        {!list.length && <p className="p-3 text-sm text-slate-500">No conversations yet.</p>}
      </section>

      <form action={sendNew} className="card space-y-3">
        <h2 className="font-semibold">New message</h2>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="to" value="picked" defaultChecked /> Staff I tick below</label>
          <label className="flex items-center gap-2"><input type="radio" name="to" value="all" /> All active officers</label>
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer underline">Choose staff</summary>
          <div className="grid sm:grid-cols-3 gap-1 mt-2 max-h-64 overflow-y-auto">
            {(staff ?? []).map((p) => (
              <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="profile_ids" value={p.id} /> {p.first_name} {p.last_name}</label>
            ))}
          </div>
        </details>
        <textarea name="body" required rows={3} className="input" placeholder="Write your message" />
        <button className="btn">Send</button>
        <p className="text-xs text-slate-500">Each person gets it in their own conversation with the office, with a push notification.</p>
      </form>
    </div>
  );
}
