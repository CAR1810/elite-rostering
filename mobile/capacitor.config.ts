import type { CapacitorConfig } from "@capacitor/cli";

// The app opens the live website, so ordinary changes to the platform reach phones without a new store release.
// Changing the address also means changing WKAppBoundDomains in ios/App/App/Info.plist and the link in www/offline.html.
const config: CapacitorConfig = {
  // Can never change once the app is in a store. Google refuses com.example, so it can't be published by accident.
  appId: "com.example.eliterota",
  appName: "Elite Rota",
  webDir: "www",
  backgroundColor: "#11151e",
  server: {
    url: "https://elite-rostering.vercel.app",
    errorPath: "offline.html",
  },
  // Needed for the saved offline pages to work inside an iPhone app
  ios: { limitsNavigationsToAppBoundDomains: true },
  plugins: {
    PushNotifications: { presentationOptions: ["banner", "list", "sound"] },
    SystemBars: { style: "DARK" },
  },
};
export default config;
