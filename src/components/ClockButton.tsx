"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { listQueue, NetworkError, QUEUE_EVENT, saveToQueue, sendClock } from "@/lib/clockQueue";

type Pos = { lat: number; lng: number; accuracy: number };

function getPosition(): Promise<Pos> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This phone can't share its location."));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? "Allow location access for Elite Rota in your phone settings, then try again." : "Couldn't get your location. Step outside or try again.")),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

/** Live camera photo with the date, time, site and GPS position stamped on it (like a timestamp camera app). */
export default function ClockButton({ shiftId, profileId, siteName, action }: { shiftId: string; profileId: string; siteName: string; action: "in" | "out" }) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [step, setStep] = useState<"idle" | "locating" | "camera" | "saving" | "queued" | "done">("idle");
  const [pos, setPos] = useState<Pos | null>(null);
  const [ready, setReady] = useState(false); // the camera picture is showing
  const [error, setError] = useState("");
  const label = action === "in" ? "Clock in" : "Clock out";

  // If this clock-in is waiting on the phone to be sent, show that instead of the button
  const checkQueue = useCallback(async () => {
    const waiting = (await listQueue()).some((r) => r.shiftId === shiftId && r.action === action && !r.error);
    setStep((cur) => (waiting ? "queued" : cur === "queued" ? "done" : cur));
  }, [shiftId, action]);
  useEffect(() => {
    checkQueue();
    window.addEventListener(QUEUE_EVENT, checkQueue);
    return () => window.removeEventListener(QUEUE_EVENT, checkQueue);
  }, [checkQueue]);

  // Attach the camera only once the video box is on the page, otherwise it stays black and the photo is empty
  useEffect(() => {
    const video = videoRef.current;
    if (step !== "camera" || !video) return;
    video.srcObject = streamRef.current;
    video.play().catch(() => {});
  }, [step]);

  const stop = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };

  async function start() {
    setError("");
    setReady(false);
    try {
      setStep("locating");
      setPos(await getPosition());
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false });
      streamRef.current = stream;
      setStep("camera");
    } catch (e) {
      stop();
      setStep("idle");
      setError(e instanceof Error && e.name !== "NotAllowedError" ? e.message : "Allow camera access for Elite Rota, then try again.");
    }
  }

  async function snap() {
    const video = videoRef.current;
    if (!video || !pos) return;
    setStep("saving");
    try {
      const w = video.videoWidth, h = video.videoHeight;
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(video, 0, 0, w, h);
      stop();
      // Stamp
      const now = new Date();
      const when = now.toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
      const lines = [`${label.toUpperCase()} · ${when}`, siteName, `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)} (±${Math.round(pos.accuracy)} m)`];
      const fs = Math.max(18, Math.round(w / 32));
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(0, h - fs * 4.4, w, fs * 4.4);
      ctx.fillStyle = "#fff";
      ctx.font = `600 ${fs}px sans-serif`;
      lines.forEach((t, i) => ctx.fillText(t, fs * 0.6, h - fs * 4.4 + fs * 1.25 * (i + 1)));
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.8));
      if (!blob?.size) throw new Error("The camera didn't take a photo. Try again.");

      const record = {
        id: `${shiftId}-${action}-${now.getTime()}`, shiftId, profileId, action, siteName,
        lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, takenAt: now.toISOString(),
        path: `${profileId}/clock-${action}-${shiftId}-${now.getTime()}.jpg`, photo: blob,
      };
      try {
        await sendClock(record);
      } catch (e) {
        if (!(e instanceof NetworkError)) throw e;
        await saveToQueue(record);
        setStep("queued");
        return;
      }
      setStep("done");
      router.refresh();
    } catch (e) {
      setStep("idle");
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    }
  }

  if (step === "queued") {
    return (
      <div className="space-y-2">
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-3 text-sm text-amber-900">
        <b>Saved on your phone.</b> No signal right now, so your clock {action} will be sent automatically when you&apos;re back online. Your time is recorded as when you took the photo.
        </div>
        {action === "in" && <ClockButton shiftId={shiftId} profileId={profileId} siteName={siteName} action="out" />}
      </div>
    );
  }
  if (step === "done") return <p className="rounded-xl bg-green-100 text-green-800 px-3 py-3 font-medium text-center">✓ {action === "in" ? "Clocked in" : "Clocked out"}</p>;

  return (
    <div className="space-y-2">
      {step === "camera" || step === "saving" ? (
        <div className="space-y-2">
          <video ref={videoRef} autoPlay playsInline muted onPlaying={() => setReady(true)} className="w-full rounded-lg bg-black" />
          <div className="flex gap-2">
            <button onClick={snap} disabled={step === "saving" || !ready} className="btn grow bg-green-600">{step === "saving" ? "Saving..." : !ready ? "Starting camera..." : `Take photo and ${label.toLowerCase()}`}</button>
            <button onClick={() => { stop(); setStep("idle"); }} className="btn-secondary">Cancel</button>
          </div>
        </div>
      ) : (
        <button onClick={start} disabled={step === "locating"} className={`btn w-full ${action === "in" ? "bg-green-600 hover:bg-green-500" : "bg-white text-slate-900 hover:bg-slate-100"}`}>
          {step === "locating" ? "Finding your location..." : label}
        </button>
      )}
      {error && <p className="rounded-lg bg-red-50 text-red-700 px-3 py-2 text-sm">{error}</p>}
    </div>
  );
}
