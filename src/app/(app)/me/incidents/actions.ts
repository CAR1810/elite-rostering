"use server";

import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";
import { londonToUtc } from "@/lib/time";
import { INCIDENT_KINDS } from "@/lib/incidents";

/** Returns an error to show on the form, so nothing the officer typed is lost. */
export async function reportIncident(id: string, form: FormData): Promise<{ error?: string }> {
  const me = await getMe();
  const text = (k: string) => (form.get(k) ?? "").toString().trim();
  const kind = text("kind");
  const occurred = londonToUtc(text("date"), text("time"));
  if (!INCIDENT_KINDS.includes(kind) || !text("description") || !text("shift_id")) return { error: "Choose the shift and type of incident, and say what happened." };
  if (isNaN(occurred.getTime())) return { error: "Enter the date and time it happened." };
  if (occurred.getTime() > Date.now() + 5 * 60000) return { error: "The time it happened is in the future. Check the date and time." };

  const supabase = await createClient();
  const services = form.getAll("services").map(String);
  const { error } = await supabase.from("incidents").insert({
    id, shift_id: text("shift_id"), reporter_id: me.id, kind, occurred_at: occurred.toISOString(),
    location: text("location") || null, description: text("description"), people: text("people") || null,
    action_taken: text("action_taken") || null, services, services_ref: text("services_ref") || null,
    photo_paths: form.getAll("photo").map(String).filter((p) => p.startsWith(`${me.id}/`)),
  });
  // Same id again means the first try did arrive but the reply was lost: treat it as sent.
  if (error?.code === "23505") return {};
  if (error?.code === "42501") return { error: "You can report on a shift from 1 hour before it starts until 7 days after it ends. Phone the office instead." };
  if (error) return { error: "The report wasn't saved. Try again, or phone the office." };

  const [{ data: shift }, { data: managers }] = await Promise.all([
    supabase.from("shifts").select("sites(name)").eq("id", text("shift_id")).maybeSingle(),
    supabase.from("profiles").select("id").eq("active", true).in("role", ["admin", "manager"]),
  ]);
  const site = (shift?.sites as unknown as { name: string } | null)?.name ?? "site";
  // For officers the push function always sends to the managers, whatever ids are passed.
  // No names or details: notifications show on locked phones.
  await sendPush([...new Set([me.id, ...(managers ?? []).map((m) => m.id)])], `Incident at ${site}`,
    `${kind}${services.length ? `. ${services.join(", ")} called` : ""}. Tap to read the report.`, `/incidents/${id}`);
  revalidatePath("/me/incidents");
  return {};
}
