// Sends web push notifications. Managers and admins can notify anyone;
// officers can only notify the managers and admins (e.g. when they send a message).
// Body: { profile_ids: string[], title: string, body: string, url?: string }
// VAPID keys live in private.settings (never in the browser or in git).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@3";
import webpush from "npm:web-push@3";
import { isNative, sendNative } from "../_shared/nativePush.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
let configured = false;
const appleTokens = {
  get: async () => (await sql`select value from private.settings where key = 'apns_token'`)[0]?.value as string | undefined,
  set: (v: string) => sql`insert into private.settings (key, value) values ('apns_token', ${v}) on conflict (key) do update set value = excluded.value`,
};

async function configure() {
  if (configured) return;
  const rows = await sql`select key, value from private.settings where key like 'vapid_%'`;
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  webpush.setVapidDetails(s.vapid_subject, s.vapid_public_key, s.vapid_private_key);
  configured = true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return new Response("Unauthorised", { status: 401, headers: cors });

    const [me] = await sql`select role from public.profiles where user_id = ${user.id} and active`;
    if (!me) return new Response("Forbidden", { status: 403, headers: cors });

    const input = await req.json();
    const { title, body, url } = input;
    let profile_ids = input.profile_ids;
    if (!["admin", "manager"].includes(me.role)) {
      profile_ids = (await sql`select id from public.profiles where active and role in ('admin','manager')`).map((r) => r.id);
    }
    if (!Array.isArray(profile_ids) || profile_ids.length === 0) {
      return Response.json({ sent: 0, failed: 0 }, { headers: cors });
    }
    await configure();
    const subs = await sql`select id, endpoint, p256dh, auth from public.push_subscriptions where profile_id = any(${profile_ids}::uuid[])`;

    let sent = 0, failed = 0;
    const payload = JSON.stringify({ title, body, url: url ?? "/me" });
    await Promise.all(subs.map(async (s) => {
      try {
        if (isNative(s.endpoint)) await sendNative(s.endpoint, { title, body, url: url ?? "/me" }, 3600, (k) => Deno.env.get(k), appleTokens);
        else await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
        sent++;
      } catch (e) {
        failed++;
        console.error(`push: ${e}`);
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sql`delete from public.push_subscriptions where id = ${s.id}`;
      }
    }));
    return Response.json({ sent, failed, devices: subs.length }, { headers: cors });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500, headers: cors });
  }
});
