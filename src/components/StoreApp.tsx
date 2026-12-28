"use client";

import { useEffect } from "react";
import { PushNotifications } from "@capacitor/push-notifications";
import { isStoreApp, registerDevice } from "@/lib/nativeApp";

/** Inside the store app: keeps this phone's notifications connected, and opens the right page when one is tapped. */
export default function StoreApp() {
  useEffect(() => {
    if (!isStoreApp()) return;
    PushNotifications.checkPermissions()
      .then((p) => { if (p.receive === "granted") return registerDevice(); })
      .catch(() => {}); // PushSetup shows the problem
    const tapped = PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
      const to = new URL(String(notification.data?.url ?? "/"), window.location.origin);
      if (to.origin !== window.location.origin) return;
      const samePage = to.pathname === window.location.pathname;
      window.location.assign(to);
      if (samePage) window.location.reload(); // only the #part changed, so the page wouldn't fetch what's new
    });
    return () => { tapped.then((h) => h.remove()); };
  }, []);
  return null;
}
