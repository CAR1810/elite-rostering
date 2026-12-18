"use client";

import { useMemo, useState } from "react";

type Site = { id: string; name: string; client_id: string; clients?: { name: string } | { name: string }[] | null };

/** Pick the client first, then one of that client's sites. Submits site_id. */
export default function ClientSitePicker({ sites }: { sites: Site[] }) {
  const clients = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of sites) if (!m.has(s.client_id)) m.set(s.client_id, (Array.isArray(s.clients) ? s.clients[0]?.name : s.clients?.name) ?? "Unnamed client");
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [sites]);
  const [clientId, setClientId] = useState("");
  const [siteId, setSiteId] = useState("");
  const clientSites = sites.filter((s) => s.client_id === clientId);

  const pickClient = (id: string) => {
    setClientId(id);
    const own = sites.filter((s) => s.client_id === id);
    setSiteId(own.length === 1 ? own[0].id : "");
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
        <select name="site_id" value={siteId} onChange={(e) => setSiteId(e.target.value)} required disabled={!clientId} className="input">
          <option value="" disabled>{clientId ? "Choose a site" : "Choose a client first"}</option>
          {clientSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
    </>
  );
}
