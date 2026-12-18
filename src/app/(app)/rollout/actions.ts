"use server";

import { headers } from "next/headers";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";

export type LinkRow = { id: string; name: string; firstName: string; phone: string | null; link?: string; error?: string; reset: boolean };
export type LinksResult = { rows: LinkRow[] } | null;

/** Make a one-time sign-in link for each ticked person (any older unused link for them stops working). */
export async function makeLinks(_: LinksResult, form: FormData): Promise<LinksResult> {
  await requireManager();
  const ids = form.getAll("ids").map(String).slice(0, 250);
  if (!ids.length) return { rows: [] };
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const supabase = await createClient();
  const { data: people } = await supabase.from("profiles").select("id, first_name, last_name, phone, user_id").in("id", ids);
  const rows: LinkRow[] = [];
  for (const p of people ?? []) {
    const { data, error } = await supabase.rpc("create_password_link", { p_profile_id: p.id });
    rows.push({
      id: p.id, name: `${p.first_name} ${p.last_name}`, firstName: p.first_name, phone: p.phone, reset: Boolean(p.user_id),
      ...(error ? { error: error.message } : { link: `${origin}/auth/set-password?token=${data}` }),
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { rows };
}

const NUDGE: Record<string, string> = {
  push: "Please turn on notifications in the Elite Rota app (open the app and tap 'Turn on notifications'), so you hear about shifts straight away.",
  profile: "Please finish your profile in the Elite Rota app (Profile tab): photo, SIA badge, 5 years of addresses and work history, documents and bank details. We need these for your BS 7858 screening.",
};

/** Send a reminder message (in-app, with a push notification) to the ticked staff. */
export async function nudge(form: FormData) {
  const me = await requireManager();
  const ids = form.getAll("ids").map(String);
  const body = NUDGE[String(form.get("kind"))];
  if (!ids.length || !body) return;
  const supabase = await createClient();
  await supabase.from("messages").insert(ids.map((profile_id) => ({ profile_id, sender_id: me.id, body })));
  await sendPush(ids, "Message from the office", body, "/me/messages");
}
