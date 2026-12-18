import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// "Yes, on time" tapped on the 2-hour attendance check notification (sent by the service worker).
export async function POST(req: Request) {
  const { shiftId, reply } = await req.json().catch(() => ({}));
  if (typeof shiftId !== "string" || reply !== "yes") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { error } = await supabase.rpc("confirm_attendance", { p_shift: shiftId, p_reply: "yes" });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  revalidatePath("/me", "layout");
  return NextResponse.json({ ok: true });
}
