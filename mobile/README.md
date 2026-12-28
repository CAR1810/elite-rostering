# iPhone and Android apps

A native shell (Capacitor 9) that opens the live website. It adds what a browser can't do: Apple and Google
notifications, an alarm sound for panic alerts, and a place in the app stores. Changes to the website reach the apps
straight away. Only changes in this folder need a new store release.

- `capacitor.config.ts`: app name, app id and website address
- `www/offline.html`: shown when the website can't be reached
- `android/app/src/main/java/.../MainActivity.java`: Android notification channels, including the alarm one
- `../src/lib/nativeApp.ts`, `../src/components/StoreApp.tsx`: the website's side
- `../supabase/functions/_shared/nativePush.ts`: sends the notifications

Capacitor's docs describe `server.url` as meant for development. We use it on purpose, because the platform is
rendered on a server and can't be packed inside the app. The main risk is Apple's rule 4.2 (an app must be more than a
repackaged website), so the review notes should point to the alarms, camera clock-in, location, QR patrols and offline use.

## Before the first release
1. **App id.** `com.example.eliterota` is a stand-in that Google refuses. Pick the real one, which can never change, and run
   `grep -rl com.example.eliterota . --exclude-dir=node_modules | xargs sed -i 's/com.example.eliterota/NEW.ID/g'`,
   then move `MainActivity.java` to the matching folder. Also change the id in `.github/workflows/mobile.yml`.
2. **Name and icon.** `appName` in the config, `strings.xml`, `CFBundleDisplayName` in `Info.plist`, and the images.
3. **Android notifications.** Make a free Firebase project, add the Android app, and put `google-services.json` in
   `android/app/`. Until then the Android app closes itself when it tries to turn notifications on.
4. **iPhone notifications.** In the Apple developer account, make a push key (.p8).
5. **Database.** Apply migration `0045_app_devices.sql`.
6. **Supabase function secrets.** `APP_ID`, `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `FCM_SERVICE_ACCOUNT`. Then
   deploy `send-push` and `cron-alerts`.
7. **Critical alerts (iPhone).** Ask Apple for the critical alerts permission, so a panic alarm sounds on silent. Once
   granted it needs the entitlement, a permission request in the app, and `critical: 1` in `nativePush.ts`.

## Check on real phones
Clock in and out (camera, location), scan a checkpoint, attach a file, open directions, use the app with no signal,
tap each kind of notification with the app open, in the background and closed, a panic alarm with the phone on silent,
sign out and confirm alerts stop.

## Known limits
- Downloads (payroll export, PDFs) and printing don't work inside the apps. Use a computer.
- "I'm safe" and "Yes, on time" buttons aren't on the notification itself. Tapping it opens the page with the button.

## Working on it
Needs Node 24. `npm ci && npx cap sync`, then `npx cap open ios` (Mac with Xcode 27) or `npx cap open android`.
