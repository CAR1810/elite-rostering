"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("error") === "no-access") {
      setError("That login isn't linked to an active staff record. Please contact the office.");
    }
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
    <main className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
      <div className="w-full max-w-sm bg-white rounded-xl shadow p-6 space-y-4">
        <h1 className="text-xl font-semibold">Elite Support Services</h1>
        <form onSubmit={signIn} className="space-y-3">
          <label className="block text-sm">
            Email
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
              className="input mt-1" placeholder="you@example.com" />
          </label>
          <label className="block text-sm">
            Password
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="input mt-1" />
          </label>
          <button type="submit" disabled={busy} className="btn w-full disabled:opacity-50">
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
      </div>
    </main>
  );
}
