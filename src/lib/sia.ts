import { addDays } from "@/lib/time";

/** Also written into the reminder in supabase/functions/cron-alerts. */
export const SIA_RECHECK_DAYS = 7;

export const SIA_PROBLEM: Record<string, string> = { suspended: "Suspended", revoked: "Revoked", not_found: "Not on the SIA register" };

type Licence = { expires_on: string; verified_on: string | null; problem: string | null };

/** In date, no known problem, and never checked or last checked a week or more ago. */
export const siaCheckDue = (l: Licence, today: string) =>
  !l.problem && l.expires_on >= today && (!l.verified_on || l.verified_on <= addDays(today, -SIA_RECHECK_DAYS));
