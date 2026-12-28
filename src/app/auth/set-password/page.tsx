"use client";

import { useState } from "react";
import AuthShell from "@/components/AuthShell";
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
    <AuthShell title="Choose a password">
        <p className="text-sm text-slate-600">You&apos;ll use it with your email to sign in from now on.</p>
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-medium text-slate-700">
            New password
            <input type="password" required minLength={8} autoComplete="new-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className="input mt-1 font-normal" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Type it again
            <input type="password" required minLength={8} autoComplete="new-password" value={confirm}
              onChange={(e) => setConfirm(e.target.value)} className="input mt-1 font-normal" />
          </label>
          <button type="submit" disabled={busy} className="btn w-full py-2.5">
            {busy ? "Saving..." : "Set password and sign in"}
          </button>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </form>
        <a href="/login" className="text-sm underline text-slate-600">Back to sign in</a>
    </AuthShell>
  );
}
