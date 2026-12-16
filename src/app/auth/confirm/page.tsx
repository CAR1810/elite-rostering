"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { EmailOtpType } from "@supabase/supabase-js";

/**
 * Sign-in link landing page. The email links here with a token_hash, and the
 * person taps the button to finish signing in. This works on any phone or
 * computer, and email security scanners that "click" links can't use up the
 * link, because nothing happens until the button is pressed.
 */
export default function ConfirmSignIn() {
  const [state, setState] = useState<"ready" | "working" | "failed">("ready");

  async function signIn() {
    setState("working");
    const url = new URL(window.location.href);
    const token_hash = url.searchParams.get("token_hash");
    const type = (url.searchParams.get("type") ?? "email") as EmailOtpType;
    if (!token_hash) return setState("failed");
    const { error } = await createClient().auth.verifyOtp({ token_hash, type });
    if (error) return setState("failed");
    window.location.replace("/");
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="card max-w-sm w-full text-center space-y-4">
        <h1 className="text-lg font-semibold">Elite Support Services</h1>
        {state === "failed" ? (
          <>
            <p>This link has expired or has already been used. Please ask for a new one.</p>
            <a href="/login" className="btn inline-block">Get a new link</a>
          </>
        ) : (
          <button onClick={signIn} disabled={state === "working"} className="btn w-full">
            {state === "working" ? "Signing you in..." : "Tap to sign in"}
          </button>
        )}
      </div>
    </main>
  );
}
