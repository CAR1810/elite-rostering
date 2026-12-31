import { fmtDay, fmtTime } from "@/lib/time";

type Offer = { seen_at: string | null; seen_tracked?: boolean };
type Booking = { status: string; decided_at?: string | null } | null | undefined;

/** When they saw the shift as it stands now: once booked, seeing the earlier offer doesn't count. */
export function seenAt(offer: Offer | undefined, booking?: Booking) {
  if (!offer?.seen_at) return null;
  if (booking?.status === "confirmed" && booking.decided_at && Date.parse(offer.seen_at) < Date.parse(booking.decided_at)) return null;
  return offer.seen_at;
}

/** "Seen Mon 4 Jan 10:15" or "Not seen yet", for managers. Null if it was sent before we kept track. */
export function seenText(offer: Offer | undefined, booking?: Booking): { text: string; cls: string } | null {
  const at = seenAt(offer, booking);
  if (at) return { text: `Seen ${fmtDay(at)} ${fmtTime(at)}`, cls: "text-green-700" };
  return offer?.seen_tracked ? { text: "Not seen yet", cls: "text-amber-700" } : null;
}
