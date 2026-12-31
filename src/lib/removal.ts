export const REMOVAL_LABEL: Record<string, string> = {
  sickness: "Sickness", no_show: "No show", cancelled_late: "Cancelled last minute", other: "Other",
};

/** "No show" or "Other: details", or null if they weren't removed. */
export function removalText(reason?: string | null, note?: string | null) {
  return reason ? [REMOVAL_LABEL[reason] ?? reason, note].filter(Boolean).join(": ") : null;
}
