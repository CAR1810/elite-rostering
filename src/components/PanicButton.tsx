"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AutoRefresh from "@/components/AutoRefresh";
import { Icon } from "@/components/AppNav";
import { fmtTime } from "@/lib/time";

type Alert = { id: string; raised_at: string; lat: number | null; acknowledged_at: string | null };

class Refused extends Error {}

async function post(body: object) {
  const res = await fetch("/api/panic", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  if (res.redirected || res.status === 401) throw new Refused("You've been signed out, so this can't be sent.");
  const data = await res.json();
  if (res.status === 409) throw new Refused(data.error);
  if (!res.ok) throw new Error();
  return data.id as string;
}

const Call999 = () => <a href="tel:999" className="btn-secondary w-full py-4 text-lg">Call 999</a>;

/** Two taps to alert every manager. Silent on this phone, and says plainly whether anyone has seen it. */
export default function PanicButton({ shiftId, alert }: { shiftId?: string; alert: Alert | null }) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "ask" | "sending">("idle");
  const [failed, setFailed] = useState(""); // why it hasn't gone, while still trying
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const located = useRef("");

  // Keep trying until it goes or they cancel.
  useEffect(() => {
    if (step !== "sending" || !shiftId) return;
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const attempt = async () => {
      try {
        await post({ shiftId });
        router.refresh(); // even if they've just pressed Stop: it went, so show that
      } catch (e) {
        if (stop) return;
        if (e instanceof Refused) { setFailed(e.message); return; }
        setFailed("No signal. Still trying to send it.");
      }
      if (!stop) timer = setTimeout(attempt, 4000); // also covers a refresh that failed; sending twice is harmless
    };
    attempt();
    return () => { stop = true; clearTimeout(timer); };
  }, [step, shiftId, router]);

  // Once it's raised, add the location. The alarm itself never waits for GPS.
  const alertId = alert?.id;
  const needsLocation = !!alert && alert.lat === null;
  useEffect(() => {
    if (alertId) { setStep("idle"); setFailed(""); }
    if (!alertId || !needsLocation || located.current === alertId || !navigator.geolocation) return;
    located.current = alertId;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { post({ alertId, lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }).then(() => router.refresh(), () => { located.current = ""; }); },
      () => { located.current = ""; }, // tried again next time the page refreshes
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
    );
  }, [alert, alertId, needsLocation, router]);

  async function safe() {
    setBusy(true);
    setError("");
    try {
      await post({ alertId, safe: true });
      router.refresh();
    } catch (e) {
      setError(e instanceof Refused ? e.message : "Not sent: no signal. Try again, or phone the office.");
    }
    setBusy(false);
  }

  if (alert) {
    return (
      <section className="card border-red-300 bg-red-50 space-y-3" aria-live="polite">
        <AutoRefresh seconds={5} />
        <h2 className="text-lg font-semibold text-red-900">Panic alert sent at {fmtTime(alert.raised_at)}</h2>
        {alert.acknowledged_at
          ? <p className="font-medium text-green-800">A manager has seen it and is dealing with it.</p>
          : <p>No manager has confirmed seeing it yet. If you&apos;re in danger, don&apos;t wait: call 999.</p>}
        <p className="text-sm text-slate-600">{alert.lat === null ? "Finding your location to send to the office." : "The office has your location."}</p>
        <Call999 />
        <button onClick={safe} disabled={busy} className="btn-secondary w-full py-3">{busy ? "Sending…" : "I'm safe now"}</button>
        <p role="alert" className="text-sm text-red-700 empty:hidden">{error}</p>
      </section>
    );
  }

  if (step === "idle") {
    return (
      <button onClick={() => setStep("ask")} className="btn-secondary w-full py-3 border-red-300 text-red-700 text-base">
        <Icon name="alarm" /> Panic button
      </button>
    );
  }
  return (
    <section className="card border-red-300 bg-red-50 space-y-3">
      <h2 className="text-lg font-semibold text-red-900">{step === "ask" ? "Alert every manager now?" : failed ? "NOT SENT YET" : "Sending…"}</h2>
      <p role="alert" className="font-medium text-red-900 empty:hidden">{failed}</p>
      <p>In immediate danger, call 999. This alerts the office, not the police.</p>
      {step === "ask" && <button onClick={() => setStep("sending")} className="btn w-full py-4 text-lg bg-red-600 hover:bg-red-700">Send alert now</button>}
      <Call999 />
      <button onClick={() => { setStep("idle"); setFailed(""); }} className="btn-secondary w-full py-3">{step === "ask" ? "Cancel" : "Stop trying"}</button>
    </section>
  );
}
