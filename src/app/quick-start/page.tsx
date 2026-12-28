import QRCode from "qrcode";
import { headers } from "next/headers";
import PrintButton from "./PrintButton";

export const metadata = { title: "Elite Rota quick start" };

const STEPS: { title: string; lines: string[] }[] = [
  { title: "Open your invite link", lines: [
    "The office sends you a link by WhatsApp or text.",
    "Tap it, choose a password, and you're signed in.",
    "The link works once and lasts 7 days. Ask the office for a new one if it has expired.",
  ] },
  { title: "Put the app on your home screen", lines: [
    "iPhone: open it in Safari, tap Share, then Add to Home Screen.",
    "Android: open it in Chrome, tap the menu, then Install app or Add to Home screen.",
    "From now on, always open it from the new icon.",
  ] },
  { title: "Turn on notifications", lines: [
    "Open the app from the icon and tap Turn on notifications, then Allow.",
    "This is how you hear about new shifts, bookings, reminders and messages.",
  ] },
  { title: "Finish your profile", lines: [
    "Tap Profile: add your photo, SIA badge, 5 years of addresses and work history, ID and right to work documents, certificates and bank details.",
    "Sign the declaration at the end. We need this for your BS 7858 screening.",
  ] },
  { title: "Find and accept work", lines: [
    "Find work lists the shifts you're qualified for. Tap Apply. You're only booked once the office confirms you.",
    "If the office books you directly, tap Accept or Decline on your Home screen.",
    "Check the uniform and site instructions on each shift.",
  ] },
  { title: "Clock in and out on site", lines: [
    "From 30 minutes before the start, open the shift and tap Clock in.",
    "Allow location and camera. It takes a photo stamped with time, date and place. You must be at the site.",
    "No signal? It saves and sends when you're back online. Tap Clock out at the end.",
  ] },
];

export default async function QuickStart() {
  const h = await headers();
  const url = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const qr = await QRCode.toString(url, { type: "svg", margin: 0, width: 120 });

  return (
    <main className="max-w-[800px] mx-auto p-6 print:p-0 text-slate-900">
      <style>{`@page { size: A4; margin: 12mm; } @media print { body { background: white; } }`}</style>
      <div className="flex items-center justify-between mb-4 print:hidden">
        <a href="/help" className="text-sm underline">← Help</a>
        <PrintButton />
      </div>

      <header className="flex items-start justify-between gap-6 border-b-2 border-slate-900 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid place-items-center w-9 h-9 rounded-lg bg-hivis text-slate-900 text-sm font-semibold [print-color-adjust:exact]">ES</span>
            <h1 className="text-2xl font-semibold">Elite Rota: quick start for officers</h1>
          </div>
          <p className="text-sm mt-2">Elite Support Services&apos; app for shifts, clocking in, pay and messages. It replaces Ubeya.</p>
          <p className="text-sm mt-1">Web address: <b>{url.replace(/^https?:\/\//, "")}</b></p>
        </div>
        <div className="text-center shrink-0">
          <div className="w-[96px] h-[96px] [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: qr }} />
          <div className="text-[10px] mt-1">Scan to open</div>
        </div>
      </header>

      <ol className="grid grid-cols-2 gap-x-6 gap-y-4 mt-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="break-inside-avoid">
            <div className="flex items-center gap-2 font-semibold">
              <span className="grid place-items-center w-6 h-6 rounded-full bg-slate-900 text-white text-xs">{i + 1}</span>
              {s.title}
            </div>
            <ul className="mt-1 ml-8 text-[13px] leading-snug list-disc space-y-0.5">
              {s.lines.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </li>
        ))}
      </ol>

      <section className="mt-5 grid grid-cols-3 gap-4 text-[13px] border-t border-slate-300 pt-3">
        <div><b>Can&apos;t make a shift?</b><br />Open it and tap &quot;Can&apos;t make this shift?&quot;. For short notice, phone the office too.</div>
        <div><b>Your pay</b><br />Home shows approved pay for this month and last, and what&apos;s still to be approved. Amounts are before tax.</div>
        <div><b>Need help?</b><br />Use the Messages tab to write to the office, or see Help in the app. Forgotten password: ask the office for a new link.</div>
      </section>
    </main>
  );
}
