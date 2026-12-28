"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { currentCheckCall, isMissed, type CheckCall } from "@/lib/checkCalls";
import { fmtTime } from "@/lib/time";

/** The officer's check calls on the on-shift card: "I'm safe" when one is due, otherwise when the next one is. */
export default function CheckCallButton({ shiftId, calls, renderedAt }: { shiftId: string; calls: CheckCall[]; renderedAt: number }) {
  const router = useRouter();
  const [now, setNow] = useState(renderedAt);
  const [madeDue, setMadeDue] = useState(0); // due time of the one just made, until the page reloads
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 15000);
    return () => clearInterval(t);
  }, []);

  const { current, next } = currentCheckCall(calls, now);
  const made = current && (current.made_at || Date.parse(current.due_at) === madeDue);

  async function send() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/check-call", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shiftId }), signal: AbortSignal.timeout(20000),
      });
      const body = res.redirected ? { error: "You've been signed out. Sign in again, or phone the office." } : await res.json();
      if (body.due_at) { setMadeDue(Date.parse(body.due_at)); router.refresh(); }
      else setError(body.error);
    } catch {
      setError("Not sent: no signal. Try again, or phone the office so they know you're safe.");
    }
    setBusy(false);
  }

  return (
    <div id="check-call" className="rounded-xl bg-white/10 p-4 space-y-3 scroll-mt-4">
      {current && !made ? (
        <>
          <p className="font-semibold">Check call due at {fmtTime(current.due_at)}. Are you safe?</p>
          {isMissed(current, now) && <p className="text-sm text-amber-300">This is overdue and the office has been alerted. Tap below now, or phone them.</p>}
          <button onClick={send} disabled={busy} className="btn-secondary w-full py-4 text-lg border-white">{busy ? "Sending…" : "Yes, I'm safe"}</button>
        </>
      ) : (
        <p className="text-sm">
          {made && <span className="text-green-300">✓ {fmtTime(current.due_at)} check call made. </span>}
          {next ? `Next check call at ${fmtTime(next.due_at)}.` : "No more check calls this shift."}
        </p>
      )}
      <p role="alert" className="text-sm text-amber-300 empty:hidden">{error}</p>
    </div>
  );
}
