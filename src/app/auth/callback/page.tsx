"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Finishes sign-in from an email link. Handles both link types:
 * - ?code=...           (link the person requested themselves on this device)
 * - #access_token=...   (link a manager sent them with "Send sign-in link")
 */
export default function AuthCallback() {
  const [message, setMessage] = useState("Signing you in...");

  useEffect(() => {
    const supabase = createClient();
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    const go = () => window.location.replace("/");

    (async () => {
      const code = url.searchParams.get("code");
      const access_token = hash.get("access_token");
      const refresh_token = hash.get("refresh_token");
      if (access_token && refresh_token) {
        const { error } = await supabase.auth.setSession({ access_token, refresh_token });
        return error ? setMessage("This link has expired. Ask for a new one.") : go();
      }
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        return error ? setMessage("This link didn't work. Open it on the same phone or computer you requested it from, or ask for a new one.") : go();
      }
      const err = hash.get("error_description") ?? url.searchParams.get("error_description");
      setMessage(err ? `${err}. Ask for a new link.` : "Nothing to sign in with. Ask for a new link.");
    })();
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="card max-w-sm text-center space-y-3">
        <p>{message}</p>
        <a href="/login" className="underline text-sm">Back to sign in</a>
      </div>
    </main>
  );
}
