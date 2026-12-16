import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, fmtDay, fmtTime, londonDate, londonToUtc } from "@/lib/time";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

const uk = (d: string) => new Date(d).toLocaleDateString("en-GB");
const daysUntil = (d: string) => Math.round((Date.parse(d) - Date.now()) / 864e5);
const name = (p: Row) => `${p.first_name} ${p.last_name}`.trim();

function Tile({ label, value, tone, href }: { label: string; value: number; tone: "red" | "amber" | "green" | "slate"; href: string }) {
  const tones = { red: "border-red-300 bg-red-50 text-red-800", amber: "border-amber-300 bg-amber-50 text-amber-800", green: "border-green-300 bg-green-50 text-green-800", slate: "border-slate-200 bg-white" };
  return (
    <a href={href} className={`rounded-xl border p-4 ${tones[tone]}`}>
      <div className="text-3xl font-semibold">{value}</div>
      <div className="text-sm">{label}</div>
    </a>
  );
}

function Panel({ id, title, empty, children, count }: { id: string; title: string; empty: string; count: number; children: React.ReactNode }) {
  return (
    <section id={id} className="card space-y-2">
      <h2 className="font-semibold">{title} <span className="text-slate-500 font-normal">({count})</span></h2>
      {count === 0 ? <p className="text-sm text-slate-500">{empty}</p> : <ul className="text-sm divide-y">{children}</ul>}
    </section>
  );
}

export default async function Dashboard() {
  const me = await requireManager();
  const supabase = await createClient();
  const today = londonDate(new Date());
  const in90 = addDays(today, 90);
  const in60 = addDays(today, 60);
  const dayStart = londonToUtc(today, "00:00").toISOString();
  const dayEnd = londonToUtc(addDays(today, 1), "00:00").toISOString();
  const weekEnd = londonToUtc(addDays(today, 8), "00:00").toISOString();
  const yearAgo = addDays(today, -365);

  const [{ data: todays }, { data: upcoming }, { data: pending }, { data: staff }, { data: certs }, { data: submitted }, { data: unchecked }] = await Promise.all([
    supabase.from("shifts").select("id, starts_at, ends_at, officers_needed, status, sites(name), positions(name), shift_applications(status, profiles(first_name, last_name, phone))")
      .gte("starts_at", dayStart).lt("starts_at", dayEnd).neq("status", "cancelled").order("starts_at"),
    supabase.from("shifts").select("id, starts_at, ends_at, officers_needed, sites(name), positions(name), shift_applications(status)")
      .eq("status", "open").gte("starts_at", new Date().toISOString()).lt("starts_at", weekEnd).order("starts_at"),
    supabase.from("shift_applications").select("shift_id, profiles(first_name, last_name), shifts!inner(starts_at, status, sites(name))")
      .eq("status", "applied").gte("shifts.starts_at", new Date().toISOString()),
    supabase.from("profiles").select("id, first_name, last_name, active, profile_positions(positions(requires_sia)), sia_licences(expires_on, verified_on), vetting_files(status, conditional_until, rtw_expires_on, approved_on, last_rescreened_on), push_subscriptions(id)")
      .eq("active", true),
    supabase.from("staff_certificates").select("name, expires_on, profiles!inner(id, first_name, last_name, active)")
      .lte("expires_on", in60).eq("profiles.active", true).order("expires_on"),
    supabase.from("vetting_files").select("submitted_on, profiles!inner(id, first_name, last_name)")
      .not("submitted_on", "is", null).in("status", ["not_started", "in_progress"]).order("submitted_on"),
    supabase.from("sia_licences").select("profile_id, profiles!inner(id, first_name, last_name)").is("verified_on", null),
  ]);
  const toCheck = new Map<string, { p: Row; what: string[] }>();
  for (const v of (submitted ?? []) as Row[]) toCheck.set(v.profiles.id, { p: v.profiles, what: [`screening details submitted ${uk(v.submitted_on)}`] });
  for (const l of (unchecked ?? []) as Row[]) {
    const e = toCheck.get(l.profiles.id) ?? { p: l.profiles, what: [] };
    e.what.push("SIA badge to check");
    toCheck.set(l.profiles.id, e);
  }

  const sia: { p: Row; issue: string; tone: string; sort: string }[] = [];
  const vetting: { p: Row; issue: string; sort: string }[] = [];
  let noPush = 0;
  for (const p of (staff ?? []) as Row[]) {
    const needsSia = (p.profile_positions ?? []).some((pp: Row) => pp.positions?.requires_sia);
    const latest = (p.sia_licences ?? []).map((l: Row) => l.expires_on).sort().at(-1) as string | undefined;
    const verified = (p.sia_licences ?? []).some((l: Row) => l.verified_on && l.expires_on >= today);
    if (needsSia && !latest) sia.push({ p, issue: "No SIA licence on file", tone: "red", sort: "0" });
    else if (latest && latest < today) sia.push({ p, issue: `Expired ${uk(latest)}`, tone: "red", sort: latest });
    else if (latest && latest <= in90) sia.push({ p, issue: `Expires ${uk(latest)} (${daysUntil(latest)} days)`, tone: "amber", sort: latest });
    else if (needsSia && !verified) sia.push({ p, issue: "Licence not checked on the SIA register", tone: "amber", sort: "1" });

    const v = Array.isArray(p.vetting_files) ? p.vetting_files[0] : p.vetting_files;
    if (v) {
      if (v.status === "not_started" || v.status === "in_progress") vetting.push({ p, issue: `BS 7858 screening ${v.status.replace("_", " ")}`, sort: "2" });
      if (v.status === "failed") vetting.push({ p, issue: "BS 7858 screening failed", sort: "0" });
      if (v.status === "conditional") vetting.push({ p, issue: `Conditional employment${v.conditional_until ? ` ends ${uk(v.conditional_until)}` : ""}`, sort: v.conditional_until ?? "1" });
      if (v.rtw_expires_on && v.rtw_expires_on <= in60) vetting.push({ p, issue: `Right to work ${v.rtw_expires_on < today ? "expired" : "expires"} ${uk(v.rtw_expires_on)}`, sort: v.rtw_expires_on });
      const last = v.last_rescreened_on ?? v.approved_on;
      if (v.status === "complete" && last && last < yearAgo) vetting.push({ p, issue: `Annual re-screen due (last ${uk(last)})`, sort: last });
    }
    if (!(p.push_subscriptions ?? []).length) noPush++;
  }
  sia.sort((a, b) => a.sort.localeCompare(b.sort));
  vetting.sort((a, b) => a.sort.localeCompare(b.sort));

  const confirmedCount = (s: Row) => s.shift_applications.filter((a: Row) => a.status === "confirmed").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p className="text-sm text-slate-600">{fmtDay(new Date())} · signed in as {me.first_name}</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <Tile label="Staff submissions to check" value={toCheck.size} tone={toCheck.size ? "amber" : "green"} href="#tocheck" />
        <Tile label="Shifts today" value={(todays ?? []).length} tone="slate" href="#today" />
        <Tile label="Not covered, next 7 days" value={(upcoming ?? []).length} tone={(upcoming ?? []).length ? "red" : "green"} href="#uncovered" />
        <Tile label="Applications to review" value={(pending ?? []).length} tone={(pending ?? []).length ? "amber" : "green"} href="#pending" />
        <Tile label="SIA licence issues" value={sia.length} tone={sia.some((s) => s.tone === "red") ? "red" : sia.length ? "amber" : "green"} href="#sia" />
        <Tile label="Certificate expiries" value={(certs ?? []).length} tone={(certs ?? []).length ? "amber" : "green"} href="#certs" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Panel id="tocheck" title="Submitted by staff, waiting for you to check" count={toCheck.size} empty="Nothing waiting to be checked.">
          {[...toCheck.values()].map((c) => (
            <li key={c.p.id} className="py-2 flex justify-between gap-2">
              <Link href={`/staff/${c.p.id}`} className="underline">{name(c.p)}</Link>
              <span className="text-amber-700">{c.what.join(" · ")}</span>
            </li>
          ))}
        </Panel>

        <Panel id="today" title="Today's shifts" count={(todays ?? []).length} empty="No shifts today.">
          {(todays ?? []).map((s: Row) => {
            const conf = s.shift_applications.filter((a: Row) => a.status === "confirmed");
            const short = conf.length < s.officers_needed;
            return (
              <li key={s.id} className="py-2">
                <Link href={`/shifts/${s.id}`} className="font-medium underline">{fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} · {s.sites?.name}</Link>
                <span className={short ? "text-red-600 ml-2" : "text-green-700 ml-2"}>{conf.length}/{s.officers_needed}</span>
                <div className="text-slate-600">{s.positions?.name}{conf.length ? ": " + conf.map((a: Row) => `${name(a.profiles)}${a.profiles.phone ? ` (${a.profiles.phone})` : ""}`).join(", ") : ""}</div>
              </li>
            );
          })}
        </Panel>

        <Panel id="uncovered" title="Shifts not covered (next 7 days)" count={(upcoming ?? []).length} empty="Every shift in the next 7 days is covered.">
          {(upcoming ?? []).map((s: Row) => (
            <li key={s.id} className="py-2 flex justify-between gap-2">
              <Link href={`/shifts/${s.id}`} className="underline">{fmtDay(s.starts_at)} {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} · {s.sites?.name}</Link>
              <span className="text-red-600 whitespace-nowrap">{confirmedCount(s)}/{s.officers_needed}{s.shift_applications.some((a: Row) => a.status === "applied") ? " · applicants" : ""}</span>
            </li>
          ))}
        </Panel>

        <Panel id="pending" title="Applications waiting for a decision" count={(pending ?? []).length} empty="Nothing to review.">
          {(pending ?? []).map((a: Row, i: number) => (
            <li key={i} className="py-2">
              <Link href={`/shifts/${a.shift_id}`} className="underline">{name(a.profiles)}</Link> applied for {a.shifts.sites?.name}, {fmtDay(a.shifts.starts_at)} {fmtTime(a.shifts.starts_at)}
            </li>
          ))}
        </Panel>

        <Panel id="sia" title="SIA licence issues" count={sia.length} empty="All SIA licences are valid for at least 90 days.">
          {sia.map((s) => (
            <li key={s.p.id} className="py-2 flex justify-between gap-2">
              <Link href={`/staff/${s.p.id}`} className="underline">{name(s.p)}</Link>
              <span className={s.tone === "red" ? "text-red-600" : "text-amber-700"}>{s.issue}</span>
            </li>
          ))}
        </Panel>

        <Panel id="certs" title="Certificates expired or expiring within 60 days" count={(certs ?? []).length} empty="No certificates expiring soon.">
          {(certs ?? []).map((c: Row, i: number) => (
            <li key={i} className="py-2 flex justify-between gap-2">
              <Link href={`/staff/${c.profiles.id}`} className="underline">{name(c.profiles)}</Link>
              <span className={c.expires_on < today ? "text-red-600" : "text-amber-700"}>{c.name}: {c.expires_on < today ? "expired" : "expires"} {uk(c.expires_on)}</span>
            </li>
          ))}
        </Panel>

        <Panel id="vetting" title="BS 7858 and right to work" count={vetting.length} empty="All vetting files are complete and up to date.">
          {vetting.map((v, i) => (
            <li key={i} className="py-2 flex justify-between gap-2">
              <Link href={`/staff/${v.p.id}`} className="underline">{name(v.p)}</Link>
              <span className="text-amber-700">{v.issue}</span>
            </li>
          ))}
        </Panel>
      </div>

      <p className="text-sm text-slate-600">
        {(staff ?? []).length} active staff · {noPush} without shift notifications turned on.
      </p>
    </div>
  );
}
