"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import HoldButton from "@/components/HoldButton";
import { fallDetector } from "@/lib/fall";
import { fmtTime } from "@/lib/time";

const ANSWER_MS = 30000;

/** Call from a tap: phones only allow movement and sound after one. Returns the sound, or throws with what to tell the officer. */
export async function allowFallWatch(): Promise<AudioContext> {
  const sound = new AudioContext();
  // iPhone: play it even with the silent switch on
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  try {
    const motion = window.DeviceMotionEvent as undefined | { requestPermission?: () => Promise<string> };
    if (motion?.requestPermission && await motion.requestPermission() !== "granted") {
      throw new Error("Your phone is blocking movement for this app. Close the app fully, open it again and tap Allow, or allow motion sensors for this site in your browser settings.");
    }
    const moves = await new Promise<boolean>((resolve) => {
      const done = (ok: boolean) => { clearTimeout(timer); window.removeEventListener("devicemotion", heard); resolve(ok); };
      const heard = (e: DeviceMotionEvent) => { if (e.accelerationIncludingGravity?.x != null) done(true); };
      const timer = setTimeout(() => done(false), 3000);
      window.addEventListener("devicemotion", heard);
    });
    if (!moves) throw new Error("This phone doesn't share its movement with the app, so fall detection can't work on it.");
    return sound;
  } catch (e) {
    sound.close();
    throw e;
  }
}

/**
 * Covers the screen while fall detection is on. Phones stop sharing movement once the screen locks, so this keeps it on,
 * black, and with buttons a pocket can't press. children is the alarm, when there is one.
 */
export default function FallWatch({ sound, children, onAlarm, onOff }: {
  sound: AudioContext; children: ReactNode; onAlarm: (fall: boolean) => void; onOff: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [deadline, setDeadline] = useState(0); // when an unanswered fall is sent; 0 = no fall
  const [left, setLeft] = useState(0);
  const [stalled, setStalled] = useState(false);
  const [gap, setGap] = useState(""); // when it wasn't watching
  const [screenError, setScreenError] = useState(false);
  const alarm = !!children;

  useEffect(() => { box.current?.showModal(); }, []);

  // Keep the screen on. The phone drops this whenever the page is hidden, so ask again each time it's back.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined, over = false;
    const keep = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (over) { got.release(); return; }
        lock = got;
        setScreenError(false);
      } catch { if (!over) setScreenError(true); }
    };
    keep();
    document.addEventListener("visibilitychange", keep);
    return () => { over = true; document.removeEventListener("visibilitychange", keep); lock?.release(); };
  }, []);

  // Watch for a fall, and notice when the phone has stopped telling us about movement
  useEffect(() => {
    if (alarm) return;
    const fell = fallDetector();
    let last = Date.now();
    const move = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (a?.x == null || a.y == null || a.z == null) return;
      const now = Date.now();
      if (now - last > 5000) setGap(`Fall detection was off from ${fmtTime(new Date(last))} to ${fmtTime(new Date(now))}, because the phone was locked or another app was open.`);
      last = now;
      setStalled(false);
      if (fell([a.x, a.y, a.z], now)) setDeadline((d) => d || now + ANSWER_MS);
    };
    window.addEventListener("devicemotion", move);
    const check = setInterval(() => { if (Date.now() - last > 5000) setStalled(true); }, 1000);
    return () => { window.removeEventListener("devicemotion", move); clearInterval(check); };
  }, [alarm]);

  const send = useCallback((fall: boolean) => { setDeadline(0); onAlarm(fall); }, [onAlarm]);

  // "Are you OK?": beep and buzz until they answer or time runs out
  useEffect(() => {
    if (!deadline || alarm) return;
    sound.resume().catch(() => {});
    const tick = () => {
      const secs = Math.ceil((deadline - Date.now()) / 1000);
      if (secs <= 0) { send(true); return; }
      setLeft(secs);
      navigator.vibrate?.(500);
      const beep = sound.createOscillator();
      beep.type = "square";
      beep.frequency.value = 880;
      beep.connect(sound.destination);
      beep.start();
      beep.stop(sound.currentTime + 0.4);
    };
    tick();
    const timer = setInterval(tick, 1000);
    // The countdown can't run with the screen off, so if it goes off, send now rather than never
    const hidden = () => { if (document.visibilityState === "hidden") send(true); };
    document.addEventListener("visibilitychange", hidden);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", hidden); };
  }, [deadline, alarm, sound, send]);

  const asking = !!deadline && !alarm;
  const problem = screenError ? "Your phone won't keep the screen on. Turn off Low Power or Battery Saver mode, then turn this on again."
    : stalled ? "Your phone has stopped sharing its movement. Turn this off and on again." : "";

  return (
    <dialog ref={box} aria-label="Fall detection" onCancel={(e) => e.preventDefault()} onClose={onOff}
      className="on-dark fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-none bg-black p-5 text-slate-300">
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-between gap-6">
        {alarm ? <div className="text-slate-900">{children}</div> : asking ? (
          <div role="alertdialog" aria-labelledby="fall-title" className="space-y-4">
            <h2 id="fall-title" className="text-4xl font-semibold text-white">Are you OK?</h2>
            <p className="text-lg">Your phone felt a fall. Every manager will be alerted in <b className="tabular-nums text-white">{left}</b> seconds.</p>
            <HoldButton onHold={() => setDeadline(0)} className="btn-accent w-full py-10 text-2xl">Hold: I&apos;m OK</HoldButton>
            <HoldButton onHold={() => send(true)} className="btn w-full bg-red-600 py-6 text-xl hover:bg-red-700">Hold: I need help now</HoldButton>
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className={`text-2xl font-semibold ${problem ? "text-red-400" : "text-white"}`}>{problem ? "Fall detection is NOT working" : "Fall detection is on"}</h2>
            <p role="alert" className="text-red-300 empty:hidden">{problem}</p>
            <p>Put the phone in your pocket like this. Don&apos;t lock it or open another app: that stops it.</p>
            {gap && <p className="text-amber-300">{gap}</p>}
            <HoldButton onHold={() => send(false)} className="w-full rounded-lg border border-red-500 py-10 text-xl font-medium text-red-300">Hold for panic alert</HoldButton>
          </div>
        )}
        {!asking && <HoldButton onHold={() => box.current?.close()} className="w-full rounded-lg border border-slate-600 py-4">Hold to turn off fall detection</HoldButton>}
      </div>
    </dialog>
  );
}
