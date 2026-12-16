import Link from "next/link";
import { getMe } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const isManager = me.role !== "officer";
  return (
    <div className="min-h-screen">
      <header className="bg-slate-900 text-white">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-6">
          <span className="font-semibold">Elite Rota</span>
          <nav className="flex gap-4 text-sm">
            {isManager && <Link href="/dashboard">Dashboard</Link>}
            {isManager && <Link href="/shifts">Rota</Link>}
            {isManager && <Link href="/shifts/calendar">Calendar</Link>}
            {isManager && <Link href="/timesheets">Timesheets</Link>}
            {isManager && <Link href="/financials">Financials</Link>}
            {isManager && <Link href="/staff">Staff</Link>}
            {isManager && <Link href="/invitations">Invitations</Link>}
            {isManager && <Link href="/clients">Clients</Link>}
            <Link href="/me">My shifts</Link>
            <Link href="/me/profile">My profile</Link>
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
