"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";
import { datesOf } from "@/lib/holidays";

export async function askForHoliday(form: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const text = (k: string) => (form.get(k) ?? "").toString().trim() || null;
  const from = text("from"), to = text("to");
  const { error } = await supabase.rpc("request_holiday", { p_from: from, p_to: to, p_hours: text("hours"), p_note: text("note") });
  if (error) redirect(`/me/holidays?${new URLSearchParams({ error: error.message })}`);
  // For officers the push function always sends to the managers, whatever ids are passed.
  const { data } = await supabase.from("profiles").select("id").eq("active", true).in("role", ["admin", "manager"]).neq("id", me.id);
  await sendPush([...new Set([...(me.role === "officer" ? [me.id] : []), ...(data ?? []).map((p) => p.id)])], "Holiday request",
    `${me.first_name} ${me.last_name} would like ${datesOf({ from_date: from!, to_date: to! })} off.`, "/holidays");
  revalidatePath("/me", "layout");
  redirect("/me/holidays?sent=1");
}

export async function withdrawHoliday(id: string) {
  await getMe();
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_holiday", { p_id: id });
  if (error) redirect(`/me/holidays?${new URLSearchParams({ error: error.message })}`);
  revalidatePath("/me/holidays");
  redirect("/me/holidays");
}
