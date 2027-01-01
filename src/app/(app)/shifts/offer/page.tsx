import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { refreshHomeLocations } from "@/lib/geo";
import { MAX_OFFER_SHIFTS } from "@/lib/offers";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime } from "@/lib/time";
import ChooseShifts, { type ShiftChoice } from "./ChooseShifts";
import ChooseStaff from "./ChooseStaff";
import { loadOffer } from "./load";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Offer several shifts in one go: choose the shifts (?shift=...), then the staff. ?posted= picks the shifts just posted together. */
export default async function OfferShiftsPage({ searchParams }: { searchParams: Promise<{ shift?: string | string[]; posted?: string; change?: string }> }) {
  await requireManager();
  const { shift, posted, change } = await searchParams;
  const supabase = await createClient();
  let ids = [...new Set([shift ?? []].flat())].filter((id) => UUID.test(id));
  if (posted && !Number.isNaN(Date.parse(posted))) {
    const { data } = await supabase.from("shifts").select("id").eq("created_at", posted).eq("status", "open");
    ids = (data ?? []).map((s) => s.id);
  }

  if (ids.length && ids.length <= MAX_OFFER_SHIFTS && !change) {
    await refreshHomeLocations(supabase);
    const { shifts, people } = await loadOffer(supabase, ids);
    if (shifts.length) {
      const query = new URLSearchParams([["change", "1"], ...shifts.map((s) => ["shift", s.id])]);
      return (
        <div className="space-y-4">
          <Link href={`/shifts/offer?${query}`} className="block w-fit text-sm underline">← Change the shifts</Link>
          <h1 className="text-2xl font-semibold">Offer {shifts.length} shift{shifts.length === 1 ? "" : "s"} to staff</h1>
          <ChooseStaff key={ids.join()} people={people}
            shifts={shifts.map((s) => ({ id: s.id, hasLocation: s.sites?.latitude != null, when: `${fmtDay(s.starts_at)} ${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)}`, where: `${s.sites?.name} · ${s.positions?.name}` }))} />
        </div>
      );
    }
  }

  const { data } = await supabase.from("shifts")
    .select("id, starts_at, ends_at, officers_needed, event_name, sites(name, clients(name)), positions(name), shift_offers(count), shift_applications(status, response)")
    .eq("status", "open").gt("starts_at", new Date().toISOString()).order("starts_at").limit(500);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const open: ShiftChoice[] = (data ?? []).map((s: any) => ({
    id: s.id, day: fmtDay(s.starts_at), time: `${fmtTime(s.starts_at)}–${fmtTime(s.ends_at)}`,
    site: [s.sites?.clients?.name, s.sites?.name].filter(Boolean).join(" · "), role: s.positions?.name, event: s.event_name,
    places: s.officers_needed - s.shift_applications.filter((a: { status: string; response: string }) => a.status === "confirmed" && a.response !== "declined").length,
    offered: s.shift_offers[0]?.count ?? 0,
  }));
  return (
    <div className="space-y-4 max-w-3xl">
      <Link href="/shifts" className="block w-fit text-sm underline">← Back to rota</Link>
      <div>
        <h1 className="text-2xl font-semibold">Offer several shifts at once</h1>
        <p className="text-sm text-slate-600">Tick the shifts to send out, then choose the staff. Each person gets one notification covering all their shifts.</p>
      </div>
      <ChooseShifts key={ids.join()} shifts={open} picked={ids} />
    </div>
  );
}
