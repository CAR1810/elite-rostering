"use client";

import Link from "next/link";
import { useState } from "react";
import { fieldLabel, REPORT_FIELDS, REPORT_GROUPS } from "@/lib/staffReport";

type Person = { id: string; name: string; roles: string; siaExpired: boolean; missing: string[] };

const STANDARD = REPORT_FIELDS.filter((f) => f.standard).map((f) => f.key);
const toggle = (set: Set<string>, key: string) => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

export default function ReportBuilder({ people, clientName, eventName, clientNames, preselect }: {
  people: Person[]; clientName: string; eventName: string; clientNames: string[]; preselect: boolean;
}) {
  const [picked, setPicked] = useState(() => new Set(preselect ? people.map((p) => p.id) : []));
  const [fields, setFields] = useState(() => new Set(STANDARD));
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const visible = people.filter((p) => !q || p.name.toLowerCase().includes(q) || p.roles.toLowerCase().includes(q));
  const incomplete = people.filter((p) => picked.has(p.id) && p.missing.some((m) => fields.has(m))).length;
  const ready = picked.size > 0 && fields.size > 0;

  return (
    <form action="/staff/report/export" method="post" className="space-y-4">
      {[...picked].map((id) => <input key={id} type="hidden" name="ids" value={id} />)}

      {eventName && <input type="hidden" name="event" value={eventName} />}

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Details to include</h2>
          <div className="flex gap-3 text-sm">
            <button type="button" className="underline" onClick={() => setFields(new Set(STANDARD))}>Standard list</button>
            <button type="button" className="underline" onClick={() => setFields(new Set(["full_name", "sia_number", "sia_expiry"]))}>Name and SIA only</button>
            <button type="button" className="underline" onClick={() => setFields(new Set())}>Clear</button>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          {REPORT_GROUPS.map((g) => (
            <fieldset key={g.title} className="space-y-1.5">
              <legend className="font-medium mb-1">{g.title}</legend>
              {g.fields.map((f) => (
                <label key={f.key} className="flex items-center gap-2">
                  <input type="checkbox" name="fields" value={f.key} checked={fields.has(f.key)} onChange={() => setFields(toggle(fields, f.key))} />
                  {f.label}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </section>

      <section className="card p-0">
        <div className="p-4 flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">Staff ({picked.size} chosen)</h2>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or role" aria-label="Search staff" className="input max-w-60" />
          <button type="button" className="text-sm underline" onClick={() => setPicked(new Set([...picked, ...visible.map((p) => p.id)]))}>Tick all shown</button>
          <button type="button" className="text-sm underline" onClick={() => setPicked(new Set())}>Untick all</button>
        </div>
        <div className="overflow-auto max-h-[28rem] border-t border-slate-200">
          <table className="w-full text-sm">
            <tbody>
              {visible.map((p) => {
                const missing = p.missing.filter((m) => fields.has(m));
                return (
                  <tr key={p.id} className="border-t border-slate-200 first:border-t-0">
                    <td className="p-2 pl-4 w-8"><input type="checkbox" aria-label={p.name} checked={picked.has(p.id)} onChange={() => setPicked(toggle(picked, p.id))} /></td>
                    <td className="p-2"><Link href={`/staff/${p.id}`} className="underline">{p.name}</Link><div className="text-xs text-slate-500">{p.roles}</div></td>
                    <td className="p-2">
                      {p.siaExpired && <div className="text-red-600">SIA licence expired</div>}
                      {missing.length ? <span className="text-amber-700">Missing: {missing.map(fieldLabel).join(", ")}</span> : <span className="text-green-700">Complete</span>}
                    </td>
                  </tr>
                );
              })}
              {!visible.length && <tr><td className="p-4 text-slate-500">{people.length ? "Nobody matches that search." : eventName ? "Nobody is booked on this event yet." : clientName ? "Nobody was booked at this client between these dates." : "No active staff yet."}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card space-y-3">
        <div className="max-w-sm">
          <label className="label" htmlFor="for">Who is it for?</label>
          <input id="for" name="for" list="report-clients" required defaultValue={clientName} className="input" placeholder="Client name" />
          <datalist id="report-clients">{clientNames.map((c) => <option key={c} value={c} />)}</datalist>
          {eventName && <p className="text-sm text-slate-600 mt-1">Event: {eventName}</p>}
        </div>
        {incomplete > 0 && <p className="text-sm text-amber-700">{incomplete} of the {picked.size} chosen {incomplete === 1 ? "has" : "have"} details missing. Those boxes will be blank.</p>}
        <div className="flex flex-wrap gap-2">
          <button name="format" value="xlsx" disabled={!ready} className="btn disabled:opacity-50">Download Excel</button>
          <button name="format" value="print" formTarget="_blank" disabled={!ready} className="btn-secondary disabled:opacity-50">Print or save as PDF</button>
        </div>
        <p className="text-xs text-slate-500">This is personal information. Only include what the client needs, and send it to a named contact. Each report is recorded in the audit log with who ran it, who it was for and what it included.</p>
      </section>
    </form>
  );
}
