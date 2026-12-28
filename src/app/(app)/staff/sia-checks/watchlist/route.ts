import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { londonDate } from "@/lib/time";

/** Every in-date licence number, one per line with no heading, to upload as an SIA watchlist. */
export async function GET() {
  await requireManager();
  const supabase = await createClient();
  const { data, error } = await supabase.from("sia_licences").select("licence_number, profiles!sia_licences_profile_id_fkey!inner(active)")
    .eq("profiles.active", true).gte("expires_on", londonDate(new Date())).order("licence_number");
  if (error) throw new Error(error.message);
  return new Response([...new Set(data.map((l) => l.licence_number))].join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="SIA watchlist.csv"' },
  });
}
