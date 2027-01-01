import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// The panic button. { shiftId, fall } raises the alarm (fall: by fall detection); { alertId, lat, lng, accuracy } adds where the officer is;
// { alertId, safe: true } says they're safe. The database checks it's their own shift or alert.
export async function POST(req: Request) {
  const { shiftId, fall, alertId, lat, lng, accuracy, safe } = await req.json().catch(() => ({}));
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data, error } = typeof shiftId === "string" ? await supabase.rpc("raise_panic", { p_shift: shiftId, p_fall: fall === true })
    : typeof alertId !== "string" ? { data: null, error: { message: "Bad request" } }
    : safe === true ? await supabase.rpc("panic_safe", { p_alert: alertId })
    : await supabase.rpc("panic_location", { p_alert: alertId, p_lat: lat, p_lng: lng, p_accuracy: accuracy });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ id: data });
}
