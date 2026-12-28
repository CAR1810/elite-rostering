"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { NetworkError, QUEUE_EVENT } from "@/lib/clockQueue";
import { patrolRounds, patrolTotals, readQr, type Checkpoint, type PatrolShift, type Visit } from "@/lib/patrol";
import { listPatrolQueue, savePatrol, sendPatrol, type PatrolRecord } from "@/lib/patrolQueue";
import { fmtTime } from "@/lib/time";

type Pos = { lat: number | null; lng: number | null; accuracy: number | null };

/** Where the phone is, or blanks: many checkpoints are indoors, so a missing location never blocks a scan. */
const getPosition = () => new Promise<Pos>((resolve) => {
  const none = { lat: null, lng: null, accuracy: null };
  if (!navigator.geolocation) return resolve(none);
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
    () => resolve(none),
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
  );
});

/** The officer's patrol on the shift they're working: this round's checkpoints, and a QR scanner to tick them off. */
export default function PatrolCard({ shiftId, shift, checkpoints, visits, renderedAt }: {
  shiftId: string; shift: PatrolShift; checkpoints: Checkpoint[]; visits: Visit[]; renderedAt: number;
}) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [now, setNow] = useState(renderedAt);
  const [waiting, setWaiting] = useState<PatrolRecord[]>([]);
  const [step, setStep] = useState<"idle" | "starting" | "scanning" | "saving">("idle");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const read = () => setWaiting(listPatrolQueue().filter((r) => r.shiftId === shiftId && !r.error));
    read();
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    import("jsqr").catch(() => {}); // fetch the QR reader now, so it's on the phone if the signal drops
    window.addEventListener(QUEUE_EVENT, read);
    return () => { clearInterval(timer); window.removeEventListener(QUEUE_EVENT, read); };
  }, [shiftId]);

  const stop = useCallback(() => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; }, []);
  useEffect(() => stop, [stop]);

  const record = useCallback(async (checkpoint: Checkpoint, code: string | null, note: string | null) => {
    setStep("saving");
    const takenAt = new Date().toISOString();
    try {
      const r: PatrolRecord = {
        id: crypto.randomUUID(), shiftId, checkpointId: checkpoint.id, checkpointName: checkpoint.name, code, note, takenAt, ...(await getPosition()),
      };
      try {
        await sendPatrol(r);
        router.refresh();
      } catch (e) {
        if (!(e instanceof NetworkError)) throw e;
        savePatrol(r);
      }
      setDone(`${checkpoint.name}, ${fmtTime(takenAt)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    }
    setStep("idle");
  }, [shiftId, router]);

  async function start() {
    setError(""); setDone(""); setStep("starting");
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
      setStep("scanning");
    } catch {
      stop();
      setStep("idle");
      setError("Allow camera access for Elite Rota, then try again.");
    }
  }

  // Look for a QR code in the camera picture a few times a second
  useEffect(() => {
    const video = videoRef.current;
    if (step !== "scanning" || !video) return;
    video.srcObject = streamRef.current;
    video.play().catch(() => {});
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    let live = true, timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      if (!live) return;
      try {
        const { default: jsQR } = await import("jsqr");
        if (!live) return;
        if (video.videoWidth) {
          const w = Math.min(640, video.videoWidth), h = Math.round((w * video.videoHeight) / video.videoWidth);
          ctx.canvas.width = w; ctx.canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
          if (found?.data) {
            const qr = readQr(found.data);
            const checkpoint = qr && checkpoints.find((c) => c.id === qr.checkpointId && !c.archived_at);
            if (qr && checkpoint) {
              live = false;
              setError("");
              stop();
              record(checkpoint, qr.code, null);
              return;
            }
            setError(qr ? "That code isn't one of this site's checkpoints." : "That isn't a patrol code. Scan the Elite Rota code at the checkpoint.");
          }
        }
      } catch {
        live = false;
        stop();
        setStep("idle");
        setError("The scanner didn't load. Check your signal and try again, or use Can't scan the code.");
        return;
      }
      timer = setTimeout(look, 200);
    };
    look();
    return () => { live = false; clearTimeout(timer); };
  }, [step, checkpoints, record, stop]);

  const pending: Visit[] = waiting.map((r) => ({ id: r.id, checkpoint_id: r.checkpointId, at: r.takenAt, scanned: !!r.code, note: r.note, distance_m: null, away: false, sent_late: true }));
  const rounds = patrolRounds(shift, checkpoints, [...visits, ...pending], now);
  const found = rounds.findIndex((r) => now < r.to);
  const index = found < 0 ? rounds.length - 1 : found;
  const round = rounds[index];
  if (!round?.stops.length) return null;
  const left = round.stops.filter((s) => s.state !== "done").length;
  const missed = patrolTotals(rounds.slice(0, index)).missed;
  const active = checkpoints.filter((c) => !c.archived_at).sort((a, b) => a.seq - b.seq);

  return (
    <div id="patrol" className="rounded-xl bg-white p-4 text-slate-900 space-y-3 scroll-mt-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Patrol {rounds.length > 1 ? `${index + 1} of ${rounds.length}` : ""}</h2>
          <p className="text-sm text-slate-600">{left ? `${left} to do by ${fmtTime(new Date(round.to))}` : index + 1 < rounds.length ? `All done. Next patrol starts at ${fmtTime(new Date(round.to))}` : "All done"}</p>
        </div>
        <span className={`pill ${left ? "" : "pill-green"}`}>{round.stops.length - left}/{round.stops.length}</span>
      </div>

      <ul className="divide-y text-sm">
        {round.stops.map(({ checkpoint, visit, state }) => (
          <li key={checkpoint.id} className="flex items-center justify-between gap-3 py-2">
            <span className="font-medium">{checkpoint.name}</span>
            {visit ? <span className="text-green-700 whitespace-nowrap tabular-nums">✓ {fmtTime(visit.at)}</span>
              : <span className={state === "missed" ? "text-red-600" : "text-slate-500"}>{state === "missed" ? "Missed" : "To do"}</span>}
          </li>
        ))}
      </ul>

      <div aria-live="polite" className="space-y-2">
        {done && <p className="rounded-lg bg-green-100 text-green-800 px-3 py-2 text-sm font-medium">✓ Recorded: {done}</p>}
        {error && <p className="rounded-lg bg-red-50 text-red-700 px-3 py-2 text-sm">{error}</p>}
      </div>

      {step === "scanning" ? (
        <div className="space-y-2">
          <video ref={videoRef} autoPlay playsInline muted className="w-full rounded-lg bg-black" />
          <p className="text-sm text-slate-600">Point the camera at the code on the checkpoint.</p>
          <button onClick={() => { stop(); setError(""); setStep("idle"); }} className="btn-secondary w-full">Cancel</button>
        </div>
      ) : (
        <button onClick={start} disabled={step !== "idle"} className="btn w-full py-3">
          {step === "starting" ? "Starting camera..." : step === "saving" ? "Saving..." : "Scan checkpoint"}
        </button>
      )}

      {step === "idle" && (
        <details className="text-sm">
          <summary className="cursor-pointer underline text-slate-600">Can&apos;t scan the code?</summary>
          <form className="space-y-2 mt-2" onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const checkpoint = active.find((c) => c.id === form.get("checkpoint"));
            const note = String(form.get("note") ?? "").trim();
            if (!checkpoint || !note) return;
            setError(""); setDone("");
            record(checkpoint, null, note);
          }}>
            <select name="checkpoint" required defaultValue="" className="input" aria-label="Checkpoint">
              <option value="" disabled>Choose the checkpoint</option>
              {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input name="note" required maxLength={300} className="input" aria-label="Why it couldn't be scanned" placeholder="Why? e.g. the code is torn" />
            <button className="btn-secondary w-full">Record without scanning</button>
            <p className="text-slate-500">The office will see that this one wasn&apos;t scanned.</p>
          </form>
        </details>
      )}
      {missed > 0 && <p className="text-sm text-amber-800">{missed} checkpoint{missed === 1 ? " was" : "s were"} missed earlier this shift.</p>}
    </div>
  );
}
