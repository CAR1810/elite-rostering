import { createClient } from "@/lib/supabase/server";

export const VAPID_PUBLIC_KEY = "BObmQUXBimM6yrjHTNVG8G0yKWJ0CAPjCvKU4uRQGOHEADQjw-baMe7PmsPMV-1Gw39sY0FwpiGmpHia7d4eWS8";

/** Send a push notification to the given staff via the send-push Supabase function. */
export async function sendPush(profileIds: string[], title: string, body: string, url = "/me") {
  if (profileIds.length === 0) return { sent: 0, failed: 0, devices: 0 };
  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke("send-push", {
    body: { profile_ids: profileIds, title, body, url },
  });
  if (error) return { sent: 0, failed: profileIds.length, devices: 0, error: error.message };
  return data as { sent: number; failed: number; devices: number };
}
