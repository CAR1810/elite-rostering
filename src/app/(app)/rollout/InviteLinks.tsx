"use client";

import { useActionState, useState } from "react";
import { makeLinks, type LinksResult, type LinkRow } from "./actions";

const message = (r: LinkRow) => r.reset
  ? `Hi ${r.firstName}, use this link to set a new password for the Elite Support Services rota app: ${r.link}`
  : `Hi ${r.firstName}, you've been invited to the Elite Support Services rota app. Use this link to choose your password and sign in: ${r.link}`;
const intl = (phone: string | null) => phone?.replace(/\D/g, "").replace(/^0/, "44");

function csv(rows: LinkRow[]) {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [["Name", "Phone", "Link", "Message"], ...rows.filter((r) => r.link).map((r) => [r.name, r.phone ?? "", r.link!, message(r)])];
  return URL.createObjectURL(new Blob(["\uFEFF" + lines.map((l) => l.map(esc).join(",")).join("\r\n")], { type: "text/csv" }));
}

/** Wraps the staff table: ticked rows become invite links, shown with WhatsApp / text / copy for each person. */
export default function InviteLinks({ children }: { children: React.ReactNode }) {
  const [result, action, pending] = useActionState<LinksResult, FormData>(makeLinks, null);
  const [copied, setCopied] = useState("");
  return (
    <div className="space-y-4">
      <form action={action} id="links-form" className="space-y-3">
        {children}
        <button className="btn" disabled={pending}>{pending ? "Creating links..." : "Create sign-in links for ticked staff"}</button>
        <p className="text-xs text-slate-500">Each link works once, for 7 days. Making a new link stops any older one for that person.</p>
      </form>
      {result && result.rows.length > 0 && (
        <div className="card space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold">{result.rows.filter((r) => r.link).length} links ready. Send each one to the person.</h2>
            <a className="btn-secondary text-xs ml-auto" href={csv(result.rows)} download="sign-in-links.csv">Download as spreadsheet</a>
          </div>
          <p className="text-sm text-slate-600">On your phone, tap WhatsApp or Text next to each person. The spreadsheet suits a bulk text service. Keep it private: anyone with a link could use it.</p>
          <ul className="divide-y text-sm">
            {result.rows.map((r) => (
              <li key={r.id} className="py-2 flex flex-wrap items-center gap-2">
                <span className="grow">{r.name}{r.phone ? <span className="text-slate-500"> · {r.phone}</span> : <span className="text-amber-700"> · no phone number</span>}</span>
                {r.error ? <span className="text-red-600">{r.error}</span> : (
                  <>
                    {intl(r.phone) && <a className="btn-secondary text-xs" target="_blank" rel="noreferrer" href={`https://wa.me/${intl(r.phone)}?text=${encodeURIComponent(message(r))}`}>WhatsApp</a>}
                    {r.phone && <a className="btn-secondary text-xs" href={`sms:${r.phone.replace(/\s/g, "")}?&body=${encodeURIComponent(message(r))}`}>Text</a>}
                    <button className="btn-secondary text-xs" onClick={async () => { await navigator.clipboard.writeText(message(r)); setCopied(r.id); }}>{copied === r.id ? "Copied" : "Copy"}</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
