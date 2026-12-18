"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Manager button on a staff record: makes a one-time link (valid 7 days) that lets
 * the person choose a password. New staff: this is their invite. Existing staff: a reset.
 * The manager sends it by text, WhatsApp or email themselves.
 */
export default function PasswordLink({ profileId, hasLogin, firstName, phone }: { profileId: string; hasLogin: boolean; firstName: string; phone: string | null }) {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function create() {
    setBusy(true);
    setError("");
    const { data, error } = await createClient().rpc("create_password_link", { p_profile_id: profileId });
    setBusy(false);
    if (error) return setError(error.message);
    setLink(`${window.location.origin}/auth/set-password?token=${data}`);
  }

  const text = hasLogin
    ? `Hi ${firstName}, use this link to set a new password for the Elite Support Services rota app: ${link}`
    : `Hi ${firstName}, you've been invited to the Elite Support Services rota app. Use this link to choose your password and sign in: ${link}`;
  const intl = phone?.replace(/\D/g, "").replace(/^0/, "44");

  return (
    <div className="space-y-2">
      <button onClick={create} disabled={busy} className="btn-secondary text-xs disabled:opacity-50">
        {busy ? "Creating..." : hasLogin ? "Password reset link" : "Invite link"}
      </button>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {link && (
        <div className="card p-3 space-y-2 text-sm bg-green-50 border-green-300 max-w-xl">
          <p>
            {hasLogin ? "Reset link ready." : "Invite link ready."} It works once, for 7 days. Send it to {firstName} yourself.
            Any older link for them has stopped working.
          </p>
          <input readOnly value={link} className="input text-xs" onFocus={(e) => e.target.select()} />
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary text-xs" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>
              {copied ? "Copied" : "Copy link"}
            </button>
            {intl && <a className="btn-secondary text-xs" href={`https://wa.me/${intl}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp</a>}
            {phone && <a className="btn-secondary text-xs" href={`sms:${phone.replace(/\s/g, "")}?&body=${encodeURIComponent(text)}`}>Text message</a>}
          </div>
        </div>
      )}
    </div>
  );
}
