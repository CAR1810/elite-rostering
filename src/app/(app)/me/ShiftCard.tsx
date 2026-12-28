import { fmtDay, fmtTime, hoursBetween } from "@/lib/time";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = any;

export const SHIFT_SELECT = "*, sites(name, address, postcode, instructions), positions(name)";

export const mapsUrl = (s: Row) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${s.sites?.address ?? ""} ${s.sites?.postcode ?? ""}`)}`;

/** Compact shift card used in lists. */
export default function ShiftCard({ s, children }: { s: Row; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm space-y-2">
      <div className="flex items-start gap-3">
        <div className="shrink-0 w-12 text-center rounded-lg bg-slate-100 py-1">
          <div className="text-[10px] uppercase font-semibold text-slate-500">{fmtDay(s.starts_at).split(" ")[0]}</div>
          <div className="text-lg font-bold leading-tight">{fmtDay(s.starts_at).split(" ")[1]}</div>
          <div className="text-[10px] uppercase text-slate-500">{fmtDay(s.starts_at).split(" ")[2]}</div>
        </div>
        <div className="grow min-w-0">
          <div className="font-semibold text-base">{fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} <span className="font-normal text-slate-500 text-sm">· {hoursBetween(s.starts_at, s.ends_at).toFixed(1)} hrs</span></div>
          <div className="truncate">{s.positions?.name} at <b>{s.sites?.name}</b></div>
          {s.job_type && <div className="font-medium text-slate-700">{s.job_type}</div>}
          <div className="text-slate-500 truncate">{s.sites?.address}, {s.sites?.postcode}</div>
        </div>
        {s.hourly_rate && <div className="shrink-0 text-right font-semibold">£{Number(s.hourly_rate).toFixed(2)}<div className="text-[10px] font-normal text-slate-500">per hour</div></div>}
      </div>
      {(s.uniform || s.notes || s.sites?.instructions) && (
        <div className="space-y-1 text-slate-600 border-t border-slate-100 pt-2">
          {s.uniform && <div><b className="text-slate-800">Uniform:</b> {s.uniform}</div>}
          {s.notes && <div>{s.notes}</div>}
          {s.sites?.instructions && <div><b className="text-slate-800">Site instructions:</b> {s.sites.instructions}</div>}
        </div>
      )}
      <a className="inline-block text-sm underline text-slate-600" target="_blank" rel="noopener noreferrer" href={mapsUrl(s)}>Directions</a>
      {children}
    </div>
  );
}
