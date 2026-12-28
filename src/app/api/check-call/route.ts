import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// "I'm safe" tapped on the officer's home page or on the check call notification (sent by the service worker).
export async function POST(req: Request) {
  const { shiftId } = await req.json().catch(() => ({}));
  if (typeof shiftId !== "string") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data, error } = await supabase.rpc("make_check_call", { p_shift: shiftId });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  revalidatePath("/me", "layout");
  return NextResponse.json({ due_at: data });
}
