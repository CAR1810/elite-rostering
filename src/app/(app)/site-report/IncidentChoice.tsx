"use client";

import { useRef } from "react";
import { fmtDay, fmtTime } from "@/lib/time";
import type { SiteIncident } from "@/lib/siteReport";

/** One incident: whether it goes in the client's report, and the wording the client reads. */
export default function IncidentChoice({ i }: { i: SiteIncident }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const words = [i.description, i.action_taken].filter(Boolean).join("\n\n");
  return (
    <li className="space-y-2 py-4">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="incident" value={i.id} defaultChecked={Boolean(i.reviewed_at)} className="mt-1" />
        <span>
          <b>{i.kind}</b>, {fmtDay(i.occurred_at)} at {fmtTime(i.occurred_at)}{i.location && <>, {i.location}</>}
          {i.services.length > 0 && <span className="block text-slate-600">{i.services.join(", ")} called{i.services_ref && `, reference ${i.services_ref}`}</span>}
          {!i.reviewed_at && <span className="block"><span className="pill pill-amber">Not reviewed yet</span></span>}
        </span>
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer underline">What the officer wrote</summary>
        <p className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 mt-1">{words}</p>
      </details>
      <label className="block"><span className="label">What the client will read</span>
        <textarea ref={box} name={`text_${i.id}`} rows={3} maxLength={4000} className="input" />
      </label>
      <button type="button" className="btn-secondary" onClick={() => { box.current!.value = words; box.current!.focus(); box.current!.dispatchEvent(new Event("input", { bubbles: true })); }}>Start from the officer&apos;s words</button>
    </li>
  );
}
