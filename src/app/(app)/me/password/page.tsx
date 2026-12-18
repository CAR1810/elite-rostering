"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function ChangePassword() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setState("saving");
    const { error } = await createClient().auth.updateUser({ password });
    if (error) {
      setState("idle");
      return setError(error.message);
    }
    setPassword("");
    setConfirm("");
    setState("done");
  }

  return (
    <div className="max-w-sm space-y-4">
      <h1 className="text-2xl font-semibold">Password</h1>
      <p className="text-sm text-slate-600">Set or change the password you sign in with.</p>
      <form onSubmit={submit} className="card space-y-3">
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
        <button type="submit" disabled={state === "saving"} className="btn w-full disabled:opacity-50">
          {state === "saving" ? "Saving..." : "Save password"}
        </button>
        {state === "done" && <p className="text-sm text-green-700">Password saved. Use it next time you sign in.</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </form>
    </div>
  );
}
