"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Landing page for a password link a manager created (invite or reset).
 * The person chooses a password, then is signed in straight away.
 */
export default function SetPassword() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    setBusy(true);
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke<{ email: string }>("set-password", { body: { token, password } });
    if (error || !data?.email) {
      let msg = "Something went wrong. Please try again.";
      try { msg = (await (error as { context?: Response })?.context?.json())?.error ?? msg; } catch {}
      setBusy(false);
      return setError(msg);
    }
    await supabase.auth.signOut({ scope: "local" });
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: data.email, password });
    if (signInError) {
      setBusy(false);
      return setError(`Your password is set. Please sign in with ${data.email}.`);
    }
    window.location.replace("/");
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
      <div className="w-full max-w-sm bg-white rounded-xl shadow p-6 space-y-4">
        <h1 className="text-xl font-semibold">Elite Support Services</h1>
        <p className="text-sm text-slate-600">Choose a password. You&apos;ll use it with your email to sign in from now on.</p>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm">
            New password
            <input type="password" required minLength={8} autoComplete="new-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className="input mt-1" />
          </label>
          <label className="block text-sm">
            Type it again
            <input type="password" required minLength={8} autoComplete="new-password" value={confirm}
              onChange={(e) => setConfirm(e.target.value)} className="input mt-1" />
          </label>
          <button type="submit" disabled={busy} className="btn w-full disabled:opacity-50">
            {busy ? "Saving..." : "Set password and sign in"}
          </button>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </form>
        <a href="/login" className="text-sm underline text-slate-600">Back to sign in</a>
      </div>
    </main>
  );
}
