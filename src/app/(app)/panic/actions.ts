"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Stops the repeat alarms and shows the officer who is dealing with it. The first manager to answer is kept. */
export async function answerPanic(id: string) {
  const me = await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("panic_alerts").update({ acknowledged_at: new Date().toISOString(), acknowledged_by: me.id })
    .eq("id", id).is("acknowledged_at", null);
  if (error) throw new Error(error.message);
  revalidatePath("/panic");
}

export async function closePanic(id: string, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("panic_alerts")
    .update({ closed_at: new Date().toISOString(), closed_by: me.id, outcome: (form.get("outcome") ?? "").toString().trim() })
    .eq("id", id).is("closed_at", null);
  if (error) throw new Error(error.message);
  revalidatePath("/panic");
}
