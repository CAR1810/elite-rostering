import { RELEASE_LABEL } from "@/lib/replies";
import { RemindButton, chasedText } from "@/components/RemindButton";

export type BoardApp = {
  profile_id?: string;
  status: string;
  last_chased_at?: string | null;
  chase_count?: number | null;
  response?: string | null;
  release_reason?: string | null;
  release_requested_at?: string | null;
  profiles?: { first_name: string; last_name: string } | null;
};

type Tag = { key: string; label: string; short: string; pill: string };

const TAGS: Record<string, Tag> = {
  confirmed: { key: "confirmed", label: "Confirmed", short: "✓", pill: "bg-green-100 text-green-800" },
  pending: { key: "pending", label: "Awaiting reply", short: "?", pill: "bg-blue-100 text-blue-800" },
  declined: { key: "declined", label: "Declined", short: "✗", pill: "bg-red-100 text-red-800" },
  release: { key: "release", label: "Release requested", short: "!", pill: "bg-amber-100 text-amber-900" },
  released: { key: "released", label: "Released", short: "–", pill: "bg-slate-200 text-slate-600" },
};

/** Where a booked officer stands on a shift, or null if they're not booked (e.g. just applied). */
export function staffTag(a: BoardApp): (Tag & { detail?: string }) | null {
  if (a.status === "withdrawn" && a.release_reason) return { ...TAGS.released, detail: RELEASE_LABEL[a.release_reason] };
  if (a.status !== "confirmed") return null;
  if (a.response === "declined") return TAGS.declined;
  if (a.release_requested_at) return { ...TAGS.release, detail: RELEASE_LABEL[a.release_reason ?? ""] };
  if (a.response === "pending") return TAGS.pending;
  return TAGS.confirmed;
}

const ORDER = ["release", "declined", "pending", "confirmed", "released"];

/** Booked staff with their reply, for rota and calendar cards. With shiftId, unanswered bookings get a Remind button. */
export function ShiftStaff({ apps, compact = false, shiftId }: { apps: BoardApp[]; compact?: boolean; shiftId?: string }) {
  const rows = apps
    .map((a) => ({ a, t: staffTag(a) }))
    .filter((r): r is { a: BoardApp; t: NonNullable<ReturnType<typeof staffTag>> } => !!r.t)
    .sort((x, y) => ORDER.indexOf(x.t.key) - ORDER.indexOf(y.t.key));
  if (!rows.length) return null;
  return (
    <div className="mt-1 space-y-0.5">
      {rows.map(({ a, t }, i) => {
        const name = a.profiles ? `${a.profiles.first_name} ${a.profiles.last_name}` : "Officer";
        return (
          <div key={i} className={`flex items-center gap-x-1 gap-y-0.5 min-w-0 ${compact || t.key === "confirmed" ? "" : "flex-wrap"}`} title={`${name}: ${t.label}${t.detail ? ` (${t.detail})` : ""}${t.key === "pending" && chasedText(a.chase_count, a.last_chased_at) ? `. ${chasedText(a.chase_count, a.last_chased_at)}` : ""}`}>
            <span className={`truncate ${compact || t.key === "confirmed" ? "" : "basis-full"} ${t.key === "declined" || t.key === "released" ? "line-through text-slate-500" : "text-slate-800"}`}>{name}</span>
            <span className={`${compact || t.key === "confirmed" ? "ml-auto" : ""} rounded px-1 text-[11px] font-medium leading-4 ${t.pill}`}>
              {compact || t.key === "confirmed" ? t.short : `${t.label}${t.detail && t.key === "release" ? `: ${t.detail}` : ""}${t.key === "pending" && a.chase_count ? ` (${a.chase_count}×)` : ""}`}
            </span>
            {shiftId && t.key === "pending" && a.profile_id && <RemindButton shiftId={shiftId} profileId={a.profile_id} small />}
          </div>
        );
      })}
    </div>
  );
}

/** True when a booked officer has declined or asked to be released, so a manager needs to act. */
export function needsAction(apps: BoardApp[]) {
  return apps.some((a) => a.status === "confirmed" && (a.response === "declined" || !!a.release_requested_at));
}

export function StaffLegend() {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-slate-600">
      {ORDER.map((k) => (
        <span key={k} className="flex items-center gap-1">
          <span className={`rounded px-1 text-[11px] font-medium leading-4 ${TAGS[k].pill}`}>{TAGS[k].short}</span> {TAGS[k].label}
        </span>
      ))}
    </div>
  );
}
