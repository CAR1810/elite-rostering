"use client";

import { useState } from "react";
import { eventDates, type ClientEvent } from "@/lib/events";

/** Pick a client, then one of its events or a range of dates. */
export default function ReportFilter({ clients, events, client, event, from, to }: {
  clients: { id: string; name: string }[]; events: ClientEvent[]; client: string; event: string; from: string; to: string;
}) {
  const [clientId, setClientId] = useState(client);
  const [eventKey, setEventKey] = useState(event);
  const own = events.filter((e) => e.clientId === clientId);

  return (
    <form className="card grid sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
      <div>
        <label className="label" htmlFor="client">Client</label>
        <select id="client" name="client" value={clientId} onChange={(e) => { setClientId(e.target.value); setEventKey(""); }} className="input">
          <option value="">All active staff</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {clientId && (
        <div>
          <label className="label" htmlFor="event">Event</label>
          <select id="event" name="event" value={eventKey} onChange={(e) => setEventKey(e.target.value)} disabled={!own.length} className="input">
            <option value="">{own.length ? "Any shift between two dates" : "No named events for this client"}</option>
            {own.map((e) => <option key={e.key} value={e.key}>{e.name} ({eventDates(e)})</option>)}
          </select>
        </div>
      )}
      {clientId && !eventKey && (
        <>
          <div className="sm:col-start-1"><label className="label" htmlFor="from">Shifts from</label><input id="from" type="date" name="from" defaultValue={from} className="input" /></div>
          <div><label className="label" htmlFor="to">Shifts to</label><input id="to" type="date" name="to" defaultValue={to} className="input" /></div>
        </>
      )}
      <button className="btn-secondary">Show staff</button>
      {clientId && !own.length && <p className="text-xs text-slate-500 sm:col-span-full">Events appear here when a shift is posted with an event name.</p>}
    </form>
  );
}
