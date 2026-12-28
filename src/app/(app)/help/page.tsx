import { getMe } from "@/lib/auth";

type Topic = { q: string; a: React.ReactNode };

const OFFICER: Topic[] = [
  { q: "Install the app on your phone", a: <>On iPhone, open the app in Safari, tap the Share button, then <b>Add to Home Screen</b>. On Android, open it in Chrome and tap <b>Install app</b> (or the menu, then Add to Home screen). Open it from the new icon from then on.</> },
  { q: "Turn on notifications", a: <>Open the app from your home screen and tap <b>Turn on notifications</b>, then Allow. You&apos;ll then hear about new shifts, bookings, reminders and messages straight away. On iPhone this only works once the app is on your home screen.</> },
  { q: "Find and apply for work", a: <>Go to <b>Find work</b>. Shifts you&apos;re qualified for appear there. Tap <b>Apply</b>. Applying isn&apos;t a booking: several people may apply and the office picks who works. You&apos;ll get a notification if you&apos;re confirmed, or a stand-down notification if someone else gets it. If the office books you directly, accept or decline it on your Home screen.</> },
  { q: "Clock in and out", a: <>When you arrive (from 30 minutes before the start), open the shift on Home and tap <b>Clock in</b>. Allow location and camera: it takes a photo stamped with the time, date and place. You must be at the site. If you have no signal it saves and sends when you&apos;re back online. Tap <b>Clock out</b> at the end.</> },
  { q: "Do a patrol", a: <>If your site has patrols, Home shows the checkpoints to visit once you&apos;ve clocked in, and when they&apos;re due. At each one tap <b>Scan checkpoint</b> and point the camera at the code. No signal is fine: it saves and sends later. If a code is damaged, tap <b>Can&apos;t scan the code?</b> and say why.</> },
  { q: "Check calls", a: <>Some sites need you to confirm you&apos;re safe at set times during your shift. When one is due you&apos;ll get a notification: tap <b>I&apos;m safe</b> on it, or open Home and tap <b>Yes, I&apos;m safe</b>. You can do it from 10 minutes before. If it isn&apos;t done within 10 minutes of the time, the office is alerted. Check calls need signal, so phone the office if you have none.</> },
  { q: "Panic button", a: <><b>If you&apos;re in immediate danger, call 999 first.</b> The panic button is on Home from 1 hour before a shift until 4 hours after it. Tap <b>Panic button</b>, then <b>Send alert now</b>. Every manager is alerted with your name, site, phone number and location, and the screen tells you when one of them has seen it. It makes no sound on your phone. It needs signal and doesn&apos;t call the police. When you&apos;re safe, tap <b>I&apos;m safe now</b>; the office will still phone you to check.</> },
  { q: "Report an incident", a: <>In an emergency call 999 first. Then, on Home, tap <b>Report an incident</b>, choose the type, say what happened and add up to 3 photos. Managers are notified straight away. You can report from 1 hour before a shift until 7 days after it.</> },
  { q: "Can't make a shift", a: <>Open the shift and tap <b>Can&apos;t make this shift?</b>, choose sickness, holiday or no longer available, and send. The office decides and lets you know. Please still phone the office if it&apos;s short notice.</> },
  { q: "Your earnings", a: <>Home shows your pay for this month and last month from shifts the office has approved, what&apos;s waiting for approval, and an estimate for shifts still to come. Amounts are before tax.</> },
  { q: "Your profile and documents", a: <>Under <b>Profile</b>, add your photo, SIA badge, 5 years of addresses and work history, ID and right to work documents, certificates and bank details, then sign the declaration. We need all of this for your BS 7858 screening.</> },
  { q: "Forgotten your password", a: <>Ask the office for a new sign-in link. You can change your password any time under Password.</> },
];

const MANAGER: Topic[] = [
  { q: "Move staff over from Ubeya", a: <>Import staff from a spreadsheet (Staff, then Import). Then go to <b>Rollout</b>, open &quot;Not invited&quot;, tick people and create sign-in links. Send each link by WhatsApp or text, or download them as a spreadsheet. Use the other Rollout tabs to chase anyone who hasn&apos;t joined, turned on notifications or finished their profile.</> },
  { q: "Post shifts and events", a: <>On the <b>Rota</b>, fill in &quot;Post a shift&quot;. Choose the job type (retail, pub or club, festival and so on) so staff know what kind of work it is; it fills in by itself if the site has a usual one. Add a row for each start time, with its role and number of staff; several rows make one event. Leave rates blank to use the site&apos;s rates. Use &quot;Copy last week&quot; for regular work.</> },
  { q: "Copy a shift to other dates", a: <>On the <b>Calendar</b>, press &quot;Copy to other dates&quot; under a shift, tap the dates you want, then choose whether to keep the same staff or leave the places open. Staff you keep are notified and asked to accept. Anyone who can&apos;t be booked on a date, such as an expired SIA licence or a clash, is left off and listed for you.</> },
  { q: "Fill a shift", a: <>Open the shift, pick a distance from home (10, 25, 50, 100 miles or Any distance for festivals with camping), tick who to offer it to and send. Staff who don&apos;t meet the rules are listed separately and can be offered with an override and a reason. Distances use each person&apos;s home postcode. Applying isn&apos;t a booking: pick the best applicant and press Confirm. Once the shift has all the staff it needs, everyone else who applied or was offered it is automatically sent a stand-down notification. You can also use <b>Assign someone directly</b>. Overriding the usual rules needs a comment.</> },
  { q: "Hours and rest warnings", a: <>You&apos;re warned when a booking would leave someone less than 11 hours&apos; rest between shifts, no full 24 hours off in 7 days, more than 60 hours in one week, or an average over 48 hours a week. You can still book them by giving a reason, which is kept on the booking. If you do, give them the missed rest as soon as you can afterwards. The average covers 17 weeks, or the time since their first shift here if that&apos;s shorter, and counts only shifts in this app. If someone has signed a 48-hour opt-out, record the date under <b>Details</b> on their staff record and the average warning stops for them.</> },
  { q: "On the day", a: <>The <b>Dashboard</b> shows who&apos;s on site, who&apos;s late (with a phone link) and who hasn&apos;t clocked out. Managers get a push notification 10 minutes after a missed start, so make sure notifications are on.</> },
  { q: "Patrols", a: <>Open a client, then the site. Under Patrols choose how often, add the checkpoints and press <b>Print QR codes</b>. Fix each code at its checkpoint. Officers scan them while clocked in. See what was done or missed each day under <b>Patrols</b> in the menu, or on the shift itself, where you can also change or turn off patrols for that shift.</> },
  { q: "Check calls", a: <>On a site&apos;s page, set <b>Check calls</b> to how often staff there must confirm they&apos;re safe. It applies to every shift there that hasn&apos;t started, and you can change it for a single shift on the shift&apos;s page before it starts. Times count from the start of the shift, for staff who have clocked in. Managers get a push notification when one is more than 10 minutes late, and another when the officer then confirms they&apos;re safe. The Dashboard shows the latest check call for everyone on site, and each shift keeps the full record.</> },
  { q: "Panic alerts", a: <>When an officer presses the panic button, every manager with notifications on is alerted, and again every minute for an hour, then every 5 minutes, until someone taps <b>I&apos;m dealing with this</b> on the <b>Panic alerts</b> page. It shows their phone number and location. A red bar also shows on every page until the alert is closed. If the officer taps I&apos;m safe the repeats stop, but the alert stays open until you&apos;ve spoken to them and written what happened. <b>Notifications can be missed</b>: a phone on silent, Do Not Disturb or with no signal won&apos;t sound. Keep one manager&apos;s phone on loud whenever staff are working, and allow Elite Rota through Do Not Disturb.</> },
  { q: "Incident reports", a: <>When an officer reports an incident, managers get a push notification and the Dashboard shows it until someone reviews it. Open <b>Incidents</b> under Reports to read it, add notes and mark it reviewed. The officer&apos;s own words can&apos;t be changed. Reports can name members of the public, so only managers, admins and the officer who wrote it can read them.</> },
  { q: "Emails to clients", a: <>Open a client and tick <b>Email this client when staff clock in on site or say they&apos;re running late</b>. The emails go to that client&apos;s contact email and give the officer&apos;s name, the site and the time. The officer&apos;s phone number and any note they wrote aren&apos;t included.</> },
  { q: "Timesheets and payroll", a: <>Under <b>Timesheets</b>, pick the pay period, correct any missed clock-outs (a reason is required) and approve. Then download the payroll export in Ubeya&apos;s format. Bank details are only included when an admin downloads it.</> },
  { q: "Rates, margins and uniform", a: <>On each site&apos;s page set the charge and pay rate for each role, the usual job type and the usual uniform. <b>Financials</b> shows charged, paid and margin by client, site and role.</> },
  { q: "Staff records and BS 7858", a: <>Staff fill in most of their own file. Check what they&apos;ve submitted from the Dashboard, verify SIA licences on the SIA register and mark them checked, and complete the screening checks on their record.</> },
  { q: "Weekly SIA licence checks", a: <>The SIA can suspend a licence before it expires, so every licence is due a fresh check each week. You get a notification once a day while any are due. Open <b>SIA licence checks</b>, compare the list with your SIA watchlist, record any that aren&apos;t active and mark the rest. Anyone suspended, revoked or missing can&apos;t be booked without an override, and the page lists the shifts they&apos;re already on so you can replace them.</> },
  { q: "Right to work share codes", a: <>When someone adds a Home Office share code it shows on the <b>Dashboard</b> under &quot;waiting for you to check&quot;. Open their record, go to <b>Right to work check</b> and press &quot;Check on the Home Office website&quot;. Download the result, add it there with the expiry date and save. It&apos;s flagged on the Dashboard from 90 days before it expires, and you and the officer get a notification at 90, 30 and 7 days.</> },
  { q: "A client asks for staff details", a: <>In the menu, under Reports, open <b>Staff details for clients</b>. Show everyone, or pick the client and then one of its events (such as a festival, all days together) or a range of dates. Then tick the people and the details the client needs, and download as Excel or print it to PDF. The list shows anything missing from each person&apos;s record. Every report is recorded in the audit log. Events come from the event name on the shifts, so use the same name for every day.</> },
  { q: "Messages", a: <>Use <b>Messages</b> for one person, several, or everyone; and &quot;Message everyone booked on this shift&quot; for briefings. Staff replies notify all managers.</> },
];

export default async function HelpPage() {
  const me = await getMe();
  const isManager = me.role !== "officer";
  const sections: [string, Topic[]][] = isManager ? [["For managers", MANAGER], ["What officers see", OFFICER]] : [["Using the app", OFFICER]];
  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Help</h1>
        {isManager && <a href="/quick-start" className="btn-secondary">Printable quick-start sheet for officers</a>}
      </div>
      {sections.map(([title, topics]) => (
        <section key={title} className="space-y-2">
          <h2 className="font-semibold text-lg">{title}</h2>
          {topics.map((t) => (
            <details key={t.q} className="card">
              <summary className="cursor-pointer font-medium">{t.q}</summary>
              <p className="text-sm text-slate-700 mt-2">{t.a}</p>
            </details>
          ))}
        </section>
      ))}
      <p className="text-sm text-slate-600">Still stuck? {isManager ? "Ask an admin." : "Message the office from the Messages tab, or phone them."}</p>
    </div>
  );
}
