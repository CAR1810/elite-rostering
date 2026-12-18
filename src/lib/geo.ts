import type { SupabaseClient } from "@supabase/supabase-js";

const norm = (pc: string) => pc.replace(/\s+/g, "").toUpperCase();

/** Look up home coordinates for active staff whose postcode is new or has changed
 *  (postcodes.io bulk lookup, free, no key). Runs as a manager; safe to call often. */
export async function refreshHomeLocations(supabase: SupabaseClient) {
  const { data } = await supabase.from("profiles").select("id, postcode, home_geocoded_postcode").eq("active", true).not("postcode", "is", null);
  const todo = (data ?? []).filter((p) => p.postcode && norm(p.postcode) !== (p.home_geocoded_postcode ?? "")).slice(0, 100);
  if (!todo.length) return;
  try {
    const r = await fetch("https://api.postcodes.io/postcodes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postcodes: todo.map((p) => p.postcode) }),
    });
    const j = await r.json();
    const results: { query: string; result: { latitude: number; longitude: number } | null }[] = j.result ?? [];
    await Promise.all(todo.map((p) => {
      const hit = results.find((x) => norm(x.query) === norm(p.postcode!))?.result;
      // Store the postcode even when not found, so a bad postcode isn't looked up on every page load
      return supabase.from("profiles").update({
        home_lat: hit?.latitude ?? null, home_lng: hit?.longitude ?? null, home_geocoded_postcode: norm(p.postcode!),
      }).eq("id", p.id);
    }));
  } catch {
    // Lookup service down: distances show as unknown until next time
  }
}
