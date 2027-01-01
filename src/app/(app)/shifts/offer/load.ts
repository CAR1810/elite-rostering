import type { SupabaseClient } from "@supabase/supabase-js";
import type { Candidate } from "@/components/OfferPicker";
import type { OfferPerson } from "@/lib/offers";

export type OfferShift = {
  id: string; starts_at: string; ends_at: string; hourly_rate: number | null; job_type: string | null;
  sites: { name: string; latitude: number | null } | null; positions: { name: string } | null;
};

/** The chosen shifts that can still be offered (unfilled and not started), and every active member of staff against each one. */
export async function loadOffer(supabase: SupabaseClient, ids: string[]): Promise<{ shifts: OfferShift[]; people: OfferPerson[] }> {
  const { data, error } = await supabase.from("shifts")
    .select("id, starts_at, ends_at, hourly_rate, job_type, sites(name, latitude), positions(name), shift_offers(profile_id)")
    .in("id", ids).eq("status", "open").gt("starts_at", new Date().toISOString()).order("starts_at");
  if (error) throw new Error(error.message);
  const shifts = data as unknown as (OfferShift & { shift_offers: { profile_id: string }[] })[];

  const people = new Map<string, OfferPerson>();
  // A few at a time, so a long list doesn't use up every database connection
  for (let i = 0; i < shifts.length; i += 6) {
    const batch = shifts.slice(i, i + 6);
    const results = await Promise.all(batch.map((s) => supabase.rpc("offer_candidates", { p_shift: s.id })));
    results.forEach((r, j) => {
      if (r.error) throw new Error(r.error.message);
      const offered = new Set(batch[j].shift_offers.map((o) => o.profile_id));
      for (const c of r.data as Candidate[]) {
        if (!people.has(c.profile_id)) people.set(c.profile_id, { id: c.profile_id, name: `${c.first_name} ${c.last_name}`, hasPush: c.has_push, cells: [] });
        people.get(c.profile_id)!.cells.push({
          shiftId: batch[j].id, miles: c.distance_miles == null ? null : Number(c.distance_miles), issues: c.issues, offered: offered.has(c.profile_id),
        });
      }
    });
  }
  return {
    shifts: shifts.map(({ id, starts_at, ends_at, hourly_rate, job_type, sites, positions }) => ({ id, starts_at, ends_at, hourly_rate, job_type, sites, positions })),
    people: [...people.values()],
  };
}
