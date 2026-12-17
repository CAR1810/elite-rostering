"use client";

import { useActionState } from "react";
import { compare, type CompareResult, type Line } from "./actions";

const h = (n: number | null) => (n === null ? "–" : n.toFixed(2));
const uk = (d: string) => d.split("-").reverse().join("/");

function Table({ title, lines, tone }: { title: string; lines: Line[]; tone: string }) {
  if (!lines.length) return null;
  return (
    <div className="card p-0 overflow-x-auto">
      <h2 className={`font-semibold p-3 ${tone}`}>{title} ({lines.length})</h2>
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left"><tr><th className="p-2">Date</th><th className="p-2">Name</th><th className="p-2">Site</th><th className="p-2 text-right">Ubeya hours</th><th className="p-2 text-right">Our hours</th><th className="p-2">Approved here?</th></tr></thead>
        <tbody>
          {lines.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)).map((l, i) => (
            <tr key={i} className="border-t">
              <td className="p-2">{uk(l.date)}</td><td className="p-2">{l.name}</td><td className="p-2">{l.site}</td>
              <td className="p-2 text-right">{h(l.ubeya)}</td><td className="p-2 text-right">{h(l.ours)}</td>
              <td className="p-2">{l.approved === undefined ? "" : l.approved ? "Yes" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CompareForm() {
  const [r, action, pending] = useActionState<CompareResult, FormData>(compare, null);
  const total = r ? r.matched.length + r.different.length + r.onlyUbeya.length + r.onlyOurs.length : 0;
  return (
    <div className="space-y-4">
      <form action={action} className="card space-y-3">
        <input type="file" name="file" accept=".xlsx,.csv" required className="text-sm" />
        <button className="btn" disabled={pending}>{pending ? "Comparing..." : "Compare"}</button>
      </form>
      {r?.error && <p className="card text-sm bg-red-50 border-red-300">{r.error}</p>}
      {r && !r.error && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="card"><div className="text-sm text-slate-600">Period</div><div className="font-semibold">{uk(r.from)} to {uk(r.to)}</div></div>
            <div className="card"><div className="text-sm text-slate-600">Ubeya hours</div><div className="text-xl font-semibold">{r.ubeyaTotal.toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-slate-600">Our hours</div><div className="text-xl font-semibold">{r.oursTotal.toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-slate-600">Shifts that match</div><div className={`text-xl font-semibold ${r.matched.length === total ? "text-green-700" : "text-amber-700"}`}>{r.matched.length} of {total}</div></div>
          </div>
          {r.matched.length === total && <p className="card bg-green-50 border-green-300 text-sm font-medium">Every shift matches Ubeya. This pay period passes the pilot check.</p>}
          <Table title="Hours differ" lines={r.different} tone="text-red-700" />
          <Table title="In Ubeya but not here" lines={r.onlyUbeya} tone="text-amber-700" />
          <Table title="Here but not in Ubeya" lines={r.onlyOurs} tone="text-amber-700" />
          <Table title="Matching" lines={r.matched} tone="text-green-700" />
        </>
      )}
    </div>
  );
}
