// Sets a password from a manager-made link (invite for new staff, or reset).
// Public endpoint (no sign-in needed): the one-time token is the proof.
// Body: { token: string, password: string }  ->  { email }
// The browser then signs in with email + password as normal.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@3";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
const fail = (message: string, status = 400) => Response.json({ error: message }, { status, headers: cors });

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  try {
    const { token, password } = await req.json();
    if (typeof token !== "string" || !/^[0-9a-f]{48}$/.test(token)) return fail("This link isn't valid. Ask the office for a new one.");
    if (typeof password !== "string" || password.length < 8) return fail("Use at least 8 characters for your password.");

    const [link] = await sql`
      select l.id, l.profile_id, p.email, p.user_id, p.active
        from public.password_links l join public.profiles p on p.id = l.profile_id
       where l.token_hash = ${await sha256(token)} and l.used_at is null and l.expires_at > now()`;
    if (!link) return fail("This link has expired or has already been used. Ask the office for a new one.");
    if (!link.active || !link.email) return fail("Your staff record isn't active. Please contact the office.");

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let userId: string | null = link.user_id;
    if (!userId) {
      // A login may already exist for this email (e.g. from an old sign-in link) without being linked.
      const [existing] = await sql`select id from auth.users where lower(email) = lower(${link.email})`;
      if (existing) {
        userId = existing.id;
      } else {
        const { data, error } = await admin.auth.admin.createUser({ email: link.email, password, email_confirm: true });
        if (error) return fail(error.message);
        userId = data.user.id; // the on_auth_user_created trigger links the staff record
      }
      await sql`update public.profiles set user_id = ${userId}, updated_at = now() where id = ${link.profile_id} and user_id is null`;
    }

    const { error } = await admin.auth.admin.updateUserById(userId!, { password, email_confirm: true });
    if (error) return fail(error.message);

    await sql`update public.password_links set used_at = now() where id = ${link.id}`;
    const [u] = await sql`select email from auth.users where id = ${userId}`;
    return Response.json({ email: u?.email ?? link.email }, { headers: cors });
  } catch (e) {
    console.error(e);
    return fail("Something went wrong. Please try again or contact the office.", 500);
  }
});
