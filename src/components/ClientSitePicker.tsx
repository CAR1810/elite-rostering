"use client";

import { useMemo, useState } from "react";
import { JOB_TYPES } from "@/lib/jobType";

type Site = { id: string; name: string; client_id: string; job_type: string | null; clients?: { name: string } | { name: string }[] | null };

/** Pick the client first, then one of that client's sites. The job type starts as the site's usual one. Submits site_id and job_type. */
export default function ClientSitePicker({ sites }: { sites: Site[] }) {
  const clients = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of sites) if (!m.has(s.client_id)) m.set(s.client_id, (Array.isArray(s.clients) ? s.clients[0]?.name : s.clients?.name) ?? "Unnamed client");
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [sites]);
  const [clientId, setClientId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [jobType, setJobType] = useState("");
  const clientSites = sites.filter((s) => s.client_id === clientId);

  const pickSite = (id: string) => {
    setSiteId(id);
    setJobType(sites.find((s) => s.id === id)?.job_type ?? "");
  };

  const pickClient = (id: string) => {
    setClientId(id);
    const own = sites.filter((s) => s.client_id === id);
    pickSite(own.length === 1 ? own[0].id : "");
  };

  return (
    <>
      <div>
        <label className="label">Client</label>
        <select value={clientId} onChange={(e) => pickClient(e.target.value)} required className="input">
          <option value="" disabled>Choose a client</option>
          {clients.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <div>
        <label className="label">Site</label>
        <select name="site_id" value={siteId} onChange={(e) => pickSite(e.target.value)} required disabled={!clientId} className="input">
          <option value="" disabled>{clientId ? "Choose a site" : "Choose a client first"}</option>
          {clientSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="job_type">Job type</label>
        <select id="job_type" name="job_type" value={jobType} onChange={(e) => setJobType(e.target.value)} required className="input">
          <option value="" disabled>Choose a job type</option>
          {JOB_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
    </>
  );
}
