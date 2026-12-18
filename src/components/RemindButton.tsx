import { chaseStaff } from "@/app/(app)/shifts/actions";
import { fmtDay, fmtTime } from "@/lib/time";

/** "Send reminder" for a booked officer who hasn't accepted or declined yet. */
export function RemindButton({ shiftId, profileId, small = false }: { shiftId: string; profileId: string; small?: boolean }) {
  return (
    <form action={chaseStaff.bind(null, shiftId, profileId)} className="inline">
      <button
        title="Send a push notification and a message asking them to accept or decline"
        className={small ? "rounded border border-blue-300 bg-white px-1 text-[10px] font-medium leading-4 text-blue-800 hover:bg-blue-50" : "btn-secondary"}
      >
        {small ? "Remind" : "Send reminder"}
      </button>
    </form>
  );
}

/** "Reminded 3 times, last Thu 18 Dec 14:05", or null if never chased. */
export function chasedText(count?: number | null, last?: string | null) {
  if (!count || !last) return null;
  return `Reminded ${count === 1 ? "once" : `${count} times`}, last ${fmtDay(last)} ${fmtTime(last)}`;
}
