"use client";

import { useEffect, useState } from "react";
import { PushNotifications } from "@capacitor/push-notifications";
import { isStoreApp, registerDevice } from "@/lib/nativeApp";
import { createClient } from "@/lib/supabase/client";

type State = "checking" | "ios-install" | "unsupported" | "ask" | "denied" | "failed" | "on";

function toUint8(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export default function PushSetup({ profileId, vapidKey }: { profileId: string; vapidKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isStoreApp()) {
      PushNotifications.checkPermissions()
        .then((p) => {
          if (p.receive !== "granted") return setState(p.receive === "denied" ? "denied" : "ask");
          return registerDevice().then(() => setState("on"));
        })
        .catch(() => setState("failed"));
      return;
    }
    const ua = navigator.userAgent;
    const isIOS = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Mac") && "ontouchend" in document);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isIOS && !standalone) return setState("ios-install");
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
    navigator.serviceWorker.register("/sw.js").then(async (reg) => {
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") return setState("on");
      setState(Notification.permission === "denied" ? "denied" : "ask");
    });
  }, []);

  async function enable() {
    setBusy(true);
    try {
      if (isStoreApp()) {
        try {
          if ((await PushNotifications.requestPermissions()).receive !== "granted") return setState("denied");
          await registerDevice();
          setState("on");
        } catch {
          setState("failed");
        }
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toUint8(vapidKey) });
      const json = sub.toJSON();
      const supabase = createClient();
      await supabase.from("push_subscriptions").upsert(
        { profile_id: profileId, endpoint: json.endpoint!, p256dh: json.keys!.p256dh, auth: json.keys!.auth, user_agent: navigator.userAgent },
        { onConflict: "endpoint" },
      );
      setState("on");
    } finally {
      setBusy(false);
    }
  }

  if (state === "checking" || state === "on") {
    return state === "on" ? <p className="text-sm text-green-700">✓ Shift notifications are on for this phone.</p> : null;
  }
  return (
    <section className="card space-y-2 border-amber-300 bg-amber-50">
      <h2 className="font-semibold">Turn on shift notifications</h2>
      {state === "ios-install" && (
        <ol className="text-sm list-decimal ml-5 space-y-1">
          <li>Tap the <b>Share</b> button at the bottom of Safari (the square with an arrow).</li>
          <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
          <li>Open <b>Elite Rota</b> from your home screen and sign in again.</li>
          <li>Come back to this page and tap <b>Turn on notifications</b>.</li>
        </ol>
      )}
      {state === "unsupported" && <p className="text-sm">This browser can&apos;t receive notifications. On Android use Chrome; on iPhone use Safari and add the app to your home screen.</p>}
      {state === "denied" && <p className="text-sm">Notifications are blocked. Turn them on for Elite Rota in your phone&apos;s Settings, then reopen the app.</p>}
      {(state === "ask" || state === "failed") && (
        <>
          <p className="text-sm">{state === "failed" ? "Notifications couldn't be turned on, so you won't get alerts on this phone. Check your signal and try again." : "Get a notification as soon as a shift is available for you."}</p>
          <button onClick={enable} disabled={busy} className="btn">{busy ? "Turning on..." : "Turn on notifications"}</button>
        </>
      )}
    </section>
  );
}
