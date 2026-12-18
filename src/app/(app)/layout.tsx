import Link from "next/link";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const isManager = me.role !== "officer";
  const supabase = await createClient();
  const { count: officeUnread } = isManager
    ? await supabase.from("messages").select("id", { count: "exact", head: true }).is("read_at", null).neq("sender_id", me.id).neq("profile_id", me.id)
    : { count: 0 };
  const { count: myUnread } = await supabase.from("messages").select("id", { count: "exact", head: true })
    .eq("profile_id", me.id).is("read_at", null).neq("sender_id", me.id);
  const badge = (n: number | null) => (n ? <span className="ml-1 rounded-full bg-red-600 text-white text-[10px] px-1.5">{n}</span> : null);
  return (
    <div className="min-h-screen">
      <header className="bg-slate-900 text-white">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-6">
          <span className="font-semibold">Elite Rota</span>
          <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {isManager && <Link href="/dashboard">Dashboard</Link>}
            {isManager && <Link href="/shifts">Rota</Link>}
            {isManager && <Link href="/shifts/calendar">Calendar</Link>}
            {isManager && <Link href="/timesheets">Timesheets</Link>}
            {isManager && <Link href="/financials">Financials</Link>}
            {isManager && <Link href="/staff">Staff</Link>}
            {isManager && <Link href="/invitations">Invitations</Link>}
            {isManager && <Link href="/clients">Clients</Link>}
            {me.role === "admin" && <Link href="/audit">Audit log</Link>}
            {isManager && <Link href="/messages">Messages{badge(officeUnread)}</Link>}
            <Link href="/me">My shifts</Link>
            <Link href="/me/profile">My profile</Link>
            <Link href="/me/password">Password</Link>
            {!isManager && <Link href="/me/messages">Messages{badge(myUnread)}</Link>}
          </nav>
          <form action="/auth/signout" method="post" className="ml-auto">
            <button className="text-sm text-slate-300">Sign out</button>
          </form>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 py-6">{children}</main>
    </div>
  );
}
