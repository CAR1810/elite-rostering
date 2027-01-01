/** One person against one shift: how far it is, why they can't work it (empty = they can), and whether they've been offered it. */
export type OfferCell = { shiftId: string; miles: number | null; issues: string[]; offered: boolean };
export type OfferPerson = { id: string; name: string; hasPush: boolean; cells: OfferCell[] };
export type OfferPlan = { person: OfferPerson; ok: OfferCell[]; blocked: OfferCell[]; offered: number; send: OfferCell[]; needsOverride: boolean };

/** The most shifts that can be offered in one go: each one checks every active member of staff. */
export const MAX_OFFER_SHIFTS = 50;

/** What one person would be sent. They get the shifts they meet the rules for, including once those
 *  have gone out; someone who meets the rules for none of them gets them all, which needs a manager's override.
 *  Shifts already offered are never sent twice. */
export function planOffer(person: OfferPerson, radius: number | null, showUnknown: boolean): OfferPlan {
  const inRange = person.cells.filter((c) => radius == null || (c.miles == null ? showUnknown : c.miles <= radius));
  const fresh = inRange.filter((c) => !c.offered);
  const ok = fresh.filter((c) => !c.issues.length);
  const blocked = fresh.filter((c) => c.issues.length);
  const needsOverride = blocked.length > 0 && inRange.every((c) => c.issues.length);
  return { person, ok, blocked, offered: inRange.length - fresh.length, send: needsOverride ? blocked : ok, needsOverride };
}
