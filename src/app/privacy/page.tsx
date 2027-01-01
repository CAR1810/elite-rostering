import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy: Elite Rostering" };

const H = ({ children }: { children: React.ReactNode }) => <h2 className="text-lg font-semibold pt-2">{children}</h2>;

/** Open to anyone: Apple and Google both need a public privacy page before the app can go in their stores. */
export default function PrivacyPage() {
  return (
    <main className="max-w-2xl mx-auto px-5 pt-[calc(2rem+env(safe-area-inset-top))] pb-16 space-y-3 text-slate-700">
      <h1 className="text-2xl font-semibold text-slate-900">Privacy</h1>
      <p>
        This app is for people who work for Elite Support Services. Elite Support Services decides how your information is used.
        The office creates your account: you can&apos;t join from the app.
      </p>

      <H>What we hold</H>
      <ul className="list-disc ml-5 space-y-1">
        <li><b>About you:</b> name, contact details, date of birth, photo, addresses, National Insurance number, passport details and next of kin.</li>
        <li><b>Screening:</b> work and education history, references, identity and right to work documents, SIA licence, criminal record checks and declarations, and the other checks BS 7858 needs.</li>
        <li><b>Work and pay:</b> shifts, when you saw them in the app, availability, holidays, hours, pay rate, bank details, and sickness if you give it as the reason you can&apos;t work.</li>
        <li><b>On shift:</b> clock-in and clock-out photos, check calls, patrols, incident reports, panic and fall alerts and messages with the office.</li>
      </ul>

      <H>Your camera and location</H>
      <p>
        The app uses your camera only when you take a photo or scan a checkpoint. It uses your location only when you clock in or out, do a patrol
        or a panic or fall alert is sent. It doesn&apos;t follow you between those times or when the app is closed. If you turn on fall detection, the app
        also reads your phone&apos;s movement while it&apos;s on. Your movement stays on your phone and isn&apos;t saved.
      </p>

      <H>Why we use it</H>
      <p>To offer you shifts, pay you, keep you safe at work, show clients that their sites were covered, and meet the law and the security screening standard.</p>

      <H>Who sees it</H>
      <ul className="list-disc ml-5 space-y-1">
        <li>Our managers. Bank details are seen only by office admins.</li>
        <li>Clients, when they need details of the staff at their site.</li>
        <li>The companies that run the service for us: Supabase (database, stored in London), Vercel (website), and Apple, Google or your browser&apos;s maker (delivering notifications).</li>
      </ul>
      <p>We don&apos;t sell your information, show adverts or track you across other apps.</p>

      <H>How long we keep it</H>
      <p>
        Clock-in and clock-out photos are deleted 12 months after the shift. Other records are kept while you work for us, and afterwards for as long as the
        law and the screening standard require.
      </p>

      <H>Your rights</H>
      <p>
        You can ask to see, correct or delete your information, or to close your account. Send the office a message in the app or speak to your manager.
        Some records have to be kept by law, and we&apos;ll tell you which. If you&apos;re unhappy with our answer, you can complain to
        the <a className="underline" href="https://ico.org.uk/make-a-complaint/">Information Commissioner&apos;s Office</a>.
      </p>
      <p className="text-sm text-slate-500">Last updated 28 December 2026</p>
    </main>
  );
}
