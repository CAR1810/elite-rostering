import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Elite Rostering",
  description: "Shifts, staff and timesheets for Elite Support Services",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Elite Rota", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#0f172a", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body className="antialiased text-slate-900">{children}</body>
    </html>
  );
}
