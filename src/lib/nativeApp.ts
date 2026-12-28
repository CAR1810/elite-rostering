import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { createClient } from "@/lib/supabase/client";

/** True inside the App Store / Google Play app, false in a browser or the home screen version. */
export const isStoreApp = () => Capacitor.isNativePlatform();

let saving: Promise<void> | undefined;

/** Gets this phone's address for notifications and saves it. Safe to call often: it does it once each time the app loads. */
export function registerDevice(): Promise<void> {
  saving ??= register().catch((e) => { saving = undefined; throw e; });
  return saving;
}

async function register() {
  let stop = () => {};
  try {
    const token = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The phone didn't answer.")), 20000);
      const handles = [
        PushNotifications.addListener("registration", (t) => resolve(t.value)),
        PushNotifications.addListener("registrationError", (e) => reject(new Error(e.error))),
      ];
      stop = () => { clearTimeout(timer); handles.forEach((h) => h.then((x) => x.remove())); };
      Promise.all(handles).then(() => PushNotifications.register()).catch(reject);
    });
    const { error } = await createClient().rpc("save_app_device", {
      p_platform: Capacitor.getPlatform() === "ios" ? "apns" : "fcm", p_token: token,
    });
    if (error) throw new Error(error.message);
  } finally {
    stop();
  }
}
