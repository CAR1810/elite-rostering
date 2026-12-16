"use client";

import { useEffect, useState } from "react";
import { createClient as createPlainClient } from "@supabase/supabase-js";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const [noAccess, setNoAccess] = useState(false);
  useEffect(() => {
    setNoAccess(new URLSearchParams(window.location.search).get("error") === "no-access");
  }, []);

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    // Implicit flow: the emailed link signs you in on whichever phone or computer opens it.
    const supabase = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false },
    });
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      setStatus("error");
      setMessage(error.message);
    } else {
      setStatus("sent");
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
      <div className="w-full max-w-sm bg-white rounded-xl shadow p-6 space-y-4">
        <h1 className="text-xl font-semibold">Elite Support Services</h1>
        <p className="text-sm text-slate-600">Sign in with your work email. We&apos;ll email you a link.</p>
        {noAccess && (
          <p className="text-sm text-red-600">
            That email isn&apos;t linked to a staff record yet. Ask a manager to add you.
          </p>
        )}
        {status === "sent" ? (
          <p className="text-sm text-green-700">Check your email for the sign-in link.</p>
        ) : (
          <form onSubmit={sendLink} className="space-y-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full border rounded-lg px-3 py-2"
            />
            <button
              type="submit"
              disabled={status === "sending"}
              className="w-full bg-slate-900 text-white rounded-lg py-2 disabled:opacity-50"
            >
              {status === "sending" ? "Sending..." : "Email me a sign-in link"}
            </button>
            {status === "error" && <p className="text-sm text-red-600">{message}</p>}
          </form>
        )}
      </div>
    </main>
  );
}
