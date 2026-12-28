"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Save the managers' notes; the button pressed can also mark the report reviewed or open it again. */
export async function reviewIncident(id: string, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const set = form.get("set");
  const { error } = await supabase.from("incidents").update({
    manager_notes: (form.get("manager_notes") ?? "").toString().trim() || null,
    ...(set === "reviewed" ? { reviewed_at: new Date().toISOString(), reviewed_by: me.id } : {}),
    ...(set === "reopen" ? { reviewed_at: null, reviewed_by: null } : {}),
  }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/incidents", "layout");
}
