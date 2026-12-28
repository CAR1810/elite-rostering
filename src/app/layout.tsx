import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const plex = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-plex" });

export const metadata: Metadata = {
  title: "Elite Rostering",
  description: "Shifts, staff and timesheets for Elite Support Services",
  icons: { icon: [{ url: "/icons/icon-v2.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Elite Rota", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#11151e", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={plex.variable}>
      <body className="antialiased font-sans text-slate-900">{children}</body>
    </html>
  );
}
