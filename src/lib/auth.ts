import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "manager" | "officer";
export type Me = { id: string; role: Role; first_name: string; last_name: string; email: string | null };

/** The signed-in user's staff record, or a redirect if they have none. */
export async function getMe(): Promise<Me> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data } = await supabase
    .from("profiles")
    .select("id, role, first_name, last_name, email")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data) redirect("/login?error=no-access");
  return data as Me;
}

export async function requireManager(): Promise<Me> {
  const me = await getMe();
  if (me.role === "officer") redirect("/me");
  return me;
}
