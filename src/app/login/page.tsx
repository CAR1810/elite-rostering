"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PushNotifications } from "@capacitor/push-notifications";
import AuthShell from "@/components/AuthShell";
import { isStoreApp } from "@/lib/nativeApp";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("error") === "no-access") {
      setError("That login isn't linked to an active staff record. Please contact the office.");
    }
    // Signed out of the store app: this phone stops getting that person's alerts
    if (query.has("signed-out") && isStoreApp()) PushNotifications.unregister().catch(() => {});
  }, []);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setBusy(false);
      setError(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
      return;
    }
    window.location.replace("/");
  }

  return (
    <AuthShell title="Sign in">
        <form onSubmit={signIn} className="space-y-4">
          <label className="block text-sm font-medium text-slate-700">
            Email
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
              className="input mt-1 font-normal" placeholder="you@example.com" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="input mt-1 font-normal" />
          </label>
          <button type="submit" disabled={busy} className="btn w-full py-2.5">
            {busy ? "Signing in..." : "Sign in"}
          </button>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </form>
        <button type="button" onClick={() => setShowHelp(!showHelp)} className="text-sm underline text-slate-600">
          Forgotten your password, or new here?
        </button>
        {showHelp && (
          <p className="text-sm text-slate-600">
            New staff are invited by the office. Ask your manager for a password link: it lets you choose a
            new password and sign in.
          </p>
        )}
        <p><Link href="/privacy" className="text-sm underline text-slate-600">Privacy</Link></p>
    </AuthShell>
  );
}
