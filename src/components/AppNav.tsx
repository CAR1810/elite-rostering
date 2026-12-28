"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Brand from "@/components/Brand";
import { listIncidents, removeIncident } from "@/lib/incidentQueue";

type IconName = "home" | "rota" | "calendar" | "clock" | "money" | "people" | "send" | "building" | "log" | "chat" | "user" | "key" | "menu" | "briefcase" | "out" | "x" | "help" | "flag" | "report" | "pin" | "alarm";

const PATHS: Record<IconName, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  rota: "M4 6h16M4 12h16M4 18h10",
  calendar: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  money: "M3 7h18v10H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 10v4m12-4v4",
  people: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm13 9v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
  building: "M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M2 21h20M8 8h3m-3 4h3m-3 4h3",
  log: "M9 5h10M9 12h10M9 19h10M5 5h.01M5 12h.01M5 19h.01",
  chat: "M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z",
  user: "M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  key: "M15 7a4 4 0 1 1-3.9 4.9L3 20v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7zm1 0h.01",
  menu: "M4 6h16M4 12h16M4 18h16",
  briefcase: "M9 6V4h6v2M4 7h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zm-1 6h18",
  out: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5m5 5H3",
  x: "M6 6l12 12M18 6 6 18",
  help: "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3m.1 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  report: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6",
  pin: "M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  alarm: "M12 8v5m0 3h.01M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0z",
  flag: "M4 21V4m0 0h12l-2 4 2 4H4",
};

export function Icon({ name, className = "w-5 h-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

type Item = { href: string; label: string; icon: IconName; badge?: number; exact?: boolean };

function isActive(path: string, item: Item, all: Item[]) {
  if (item.exact || item.href === "/me") return path === item.href;
  if (path !== item.href && !path.startsWith(item.href + "/")) return false;
  // Prefer the most specific link (e.g. /shifts/calendar over /shifts)
  return !all.some((o) => o.href.length > item.href.length && (path === o.href || path.startsWith(o.href + "/")));
}

function Badge({ n }: { n?: number }) {
  return n ? <span className="min-w-[18px] h-[18px] rounded-full bg-red-600 text-white text-[10px] font-semibold leading-[18px] text-center px-1">{n > 99 ? "99+" : n}</span> : null;
}

function SignOut({ className, profileId }: { className: string; profileId: string }) {
  // Unsent incident reports can name members of the public, so they aren't left on the phone after signing out
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const unsent = await listIncidents(profileId);
    if (!unsent.length) return form.submit();
    if (!navigator.onLine) return alert("You have an incident report waiting to send. Get signal so it can send, then sign out.");
    if (!confirm(`${unsent.length === 1 ? "An incident report hasn't" : `${unsent.length} incident reports haven't`} been sent to the office. Sign out and delete from this phone?`)) return;
    try {
      const res = await fetch("/auth/signout", { method: "POST", redirect: "manual" });
      if (res.type !== "opaqueredirect") throw new Error(); // signed out always redirects to the sign-in page
      for (const r of unsent) await removeIncident(r.id);
      window.location.href = "/login?signed-out=1";
    } catch {
      alert("Couldn't sign out. Check your signal and try again.");
    }
  }
  return (
    <form action="/auth/signout" method="post" onSubmit={submit}>
      <button className={className}><Icon name="out" /> Sign out</button>
    </form>
  );
}

export default function AppNav({ profileId, isManager, isAdmin, officeUnread, myUnread, firstName }: {
  profileId: string; isManager: boolean; isAdmin: boolean; officeUnread: number; myUnread: number; firstName: string;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);

  if (!isManager) {
    // Officers: bottom tab bar on phones, slim top bar on bigger screens
    const tabs: Item[] = [
      { href: "/me", label: "Home", icon: "home" },
      { href: "/me/shifts", label: "Find work", icon: "briefcase" },
      { href: "/me/messages", label: "Messages", icon: "chat", badge: myUnread },
      { href: "/me/profile", label: "Profile", icon: "user" },
    ];
    return (
      <>
        <header className="on-dark bg-slate-900 text-white pt-[env(safe-area-inset-top)] sticky top-0 z-30">
          <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-6">
            <Link href="/me"><Brand /></Link>
            <nav className="hidden md:flex items-center gap-1 text-sm">
              {tabs.map((t) => (
                <Link key={t.href} href={t.href} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg ${isActive(path, t, tabs) ? "bg-white/15" : "text-slate-300 hover:text-white"}`}>
                  {t.label} <Badge n={t.badge} />
                </Link>
              ))}
              <Link href="/me/password" className={`px-3 py-1.5 rounded-lg ${path === "/me/password" ? "bg-white/15" : "text-slate-300 hover:text-white"}`}>Password</Link>
              <Link href="/help" className={`px-3 py-1.5 rounded-lg ${path === "/help" ? "bg-white/15" : "text-slate-300 hover:text-white"}`}>Help</Link>
            </nav>
            <div className="ml-auto"><SignOut profileId={profileId} className="flex items-center gap-1.5 text-sm text-slate-300 hover:text-white" /></div>
          </div>
        </header>
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]">
          <div className="grid grid-cols-4">
            {tabs.map((t) => {
              const on = isActive(path, t, tabs);
              return (
                <Link key={t.href} href={t.href} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-slate-900" : "text-slate-600"}`}>
                  <span className={`rounded-full px-4 py-0.5 transition-colors ${on ? "bg-hivis" : ""}`}><Icon name={t.icon} className="w-6 h-6" /></span>
                  {t.label}
                  {t.badge ? <span className="absolute top-1 left-1/2 ml-2"><Badge n={t.badge} /></span> : null}
                </Link>
              );
            })}
          </div>
        </nav>
      </>
    );
  }

  // Managers: sidebar on desktop, top bar + bottom tabs + "More" drawer on phones
  const groups: { title: string; items: Item[] }[] = [
    { title: "Today", items: [
      { href: "/dashboard", label: "Dashboard", icon: "home" },
      { href: "/messages", label: "Messages", icon: "chat", badge: officeUnread },
    ] },
    { title: "Scheduling", items: [
      { href: "/shifts", label: "Rota", icon: "rota" },
      { href: "/shifts/calendar", label: "Calendar", icon: "calendar" },
      { href: "/invitations", label: "Invitations", icon: "send" },
    ] },
    { title: "People and sites", items: [
      { href: "/staff", label: "Staff", icon: "people" },
      { href: "/staff/sia-checks", label: "SIA licence checks", icon: "key" },
      { href: "/rollout", label: "Rollout", icon: "flag" },
      { href: "/clients", label: "Clients", icon: "building" },
      { href: "/holidays", label: "Holidays", icon: "calendar" },
    ] },
    { title: "Reports", items: [
      { href: "/patrols", label: "Patrols", icon: "pin" },
      { href: "/panic", label: "Panic alerts", icon: "alarm" },
      { href: "/incidents", label: "Incidents", icon: "flag" },
      { href: "/site-report", label: "Site report for clients", icon: "report" },
      { href: "/staff/report", label: "Staff details for clients", icon: "report" },
    ] },
    { title: "Money", items: [
      { href: "/timesheets", label: "Timesheets", icon: "clock" },
      { href: "/financials", label: "Financials", icon: "money" },
    ] },
    { title: "My account", items: [
      { href: "/me", label: "My shifts", icon: "briefcase" },
      { href: "/me/profile", label: "My profile", icon: "user" },
      { href: "/me/password", label: "Password", icon: "key" },
      { href: "/help", label: "Help", icon: "help" },
      ...(isAdmin ? [{ href: "/audit", label: "Audit log", icon: "log" as IconName }] : []),
    ] },
  ];
  const all = groups.flatMap((g) => g.items);
  const tabs: Item[] = [all[0], all[2], all[5], all[1]]; // Dashboard, Rota, Staff, Messages
  const moreActive = !tabs.some((t) => isActive(path, t, all));

  const list = (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.title}>
          <div className="px-3 mb-1 text-xs text-slate-400">{g.title}</div>
          {g.items.map((i) => (
            <Link key={i.href} href={i.href} className={`flex items-center gap-3 px-3 py-1.5 rounded-lg text-sm transition-colors ${isActive(path, i, all) ? "bg-white/10 text-white font-medium [&>svg]:text-hivis" : "text-slate-300 hover:bg-white/5 hover:text-white"}`}>
              <Icon name={i.icon} /> <span className="grow">{i.label}</span> <Badge n={i.badge} />
            </Link>
          ))}
        </div>
      ))}
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="on-dark hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col bg-slate-900 text-white">
        <div className="h-16 px-5 flex items-center"><Link href="/dashboard"><Brand /></Link></div>
        <nav className="grow overflow-y-auto px-2 pb-4">{list}</nav>
        <div className="border-t border-white/10 px-5 py-3 text-sm flex items-center justify-between">
          <span className="text-slate-400 truncate">{firstName}</span>
          <SignOut profileId={profileId} className="flex items-center gap-1.5 text-slate-300 hover:text-white" />
        </div>
      </aside>

      {/* Phone / tablet top bar */}
      <header className="on-dark lg:hidden bg-slate-900 text-white pt-[env(safe-area-inset-top)] sticky top-0 z-30">
        <div className="px-4 h-14 flex items-center">
          <Link href="/dashboard"><Brand /></Link>
        </div>
      </header>

      {/* Phone / tablet bottom tabs */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {tabs.map((t) => {
            const on = isActive(path, t, all) && !open;
            return (
              <Link key={t.href} href={t.href} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-slate-900" : "text-slate-600"}`}>
                <span className={`rounded-full px-4 py-0.5 transition-colors ${on ? "bg-hivis" : ""}`}><Icon name={t.icon} className="w-6 h-6" /></span>
                {t.label}
                {t.badge ? <span className="absolute top-1 left-1/2 ml-2"><Badge n={t.badge} /></span> : null}
              </Link>
            );
          })}
          <button onClick={() => setOpen(!open)} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${open || moreActive ? "text-slate-900" : "text-slate-600"}`}>
            <span className={`rounded-full px-4 py-0.5 transition-colors ${open || moreActive ? "bg-hivis" : ""}`}><Icon name={open ? "x" : "menu"} className="w-6 h-6" /></span>
            More
          </button>
        </div>
      </nav>

      {/* "More" drawer */}
      {open && (
        <div className="lg:hidden fixed inset-0 z-30" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div className="absolute bottom-0 inset-x-0 max-h-[80vh] overflow-y-auto rounded-t-2xl on-dark bg-slate-900 text-white px-2 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            {list}
            <div className="mt-5 border-t border-white/10 pt-3 px-3 flex items-center justify-between text-sm">
              <span className="text-slate-400">Signed in as {firstName}</span>
              <SignOut profileId={profileId} className="flex items-center gap-1.5 text-slate-300" />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
