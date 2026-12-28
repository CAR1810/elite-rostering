import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SIA_PROBLEM } from "@/lib/sia";
import { coversYears, findGaps, identityDone } from "@/lib/vetting";
import AddressCoverage from "@/components/AddressCoverage";
import ImageUpload from "@/components/ImageUpload";
import DocumentUpload from "@/components/DocumentUpload";
import IdentityFields from "@/components/IdentityFields";
import {
  addMyAddress, addMyCertificate, addMyHistory, addMySia, removeMyAddress, removeMyHistory, removeMySia,
  saveMyBank, saveMyDetails, saveMyIdentity, saveShareCode, signDeclarations,
} from "./actions";

const uk = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB") : "—");

function F({ label, name, type = "text", value, required }: { label: string; name: string; type?: string; value?: unknown; required?: boolean }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input name={name} type={type} required={required} defaultValue={(value as string) ?? ""} className="input" />
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <section id={`step-${n}`} className="card space-y-3">
      <h2 className="font-semibold">{done ? "✓" : `${n}.`} {title}</h2>
      {children}
    </section>
  );
}

export default async function MyProfile() {
  const me = await getMe();
  const supabase = await createClient();
  const [{ data: p }, { data: sia }, { data: addresses }, { data: history }, { data: certs }, { data: bank }, { data: vet }, { data: identity }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", me.id).single(),
    supabase.from("sia_licences").select("*").eq("profile_id", me.id).order("expires_on", { ascending: false }),
    supabase.from("address_history").select("*").eq("profile_id", me.id).order("from_date", { ascending: false }),
    supabase.from("history_entries").select("*").eq("profile_id", me.id).order("from_date", { ascending: false }),
    supabase.from("staff_certificates").select("*").eq("profile_id", me.id).order("expires_on"),
    supabase.from("bank_details").select("*").eq("profile_id", me.id).maybeSingle(),
    supabase.rpc("my_vetting").maybeSingle(),
    supabase.from("staff_identity").select("*").eq("profile_id", me.id).maybeSingle(),
  ]);
  const photoUrl = p?.photo_path ? (await supabase.storage.from("staff-documents").createSignedUrl(p.photo_path, 3600)).data?.signedUrl : null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const v: any = vet ?? {};
  const gaps = findGaps(history ?? []);

  const steps = [
    { title: "Photo and personal details", done: Boolean(p?.photo_path && p?.phone && p?.date_of_birth) },
    { title: "SIA licence", done: (sia ?? []).length > 0 },
    { title: "Addresses for the last 5 years", done: coversYears(addresses ?? []) },
    { title: "Employment and education for the last 5 years", done: coversYears(history ?? []) },
    { title: "Identity and right to work documents", done: v.id_docs > 0 && v.address_docs > 0 && (v.rtw_docs > 0 || Boolean(v.rtw_share_code)) },
    { title: "Training and certificates", done: (certs ?? []).length > 0 },
    { title: "Bank details", done: Boolean(bank?.account_number) },
    { title: "NI number, passport and next of kin", done: identityDone(identity) },
    { title: "Sign your declarations", done: Boolean(v.declaration_signed_on) },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="text-2xl font-semibold">My profile</h1>
        <p className="text-sm text-slate-600">
          We need this information to screen you to the BS 7858 standard before you can work. The office will check everything you add.
        </p>
      </div>

      <section className="card space-y-2">
        <div className="flex justify-between text-sm"><b>Your progress</b><span>{doneCount} of {steps.length} done</span></div>
        <div className="h-2 bg-slate-100 rounded"><div className="h-2 bg-green-500 rounded" style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
        <ul className="grid sm:grid-cols-2 text-sm gap-1">
          {steps.map((s, i) => <li key={s.title}><a href={`#step-${i + 1}`} className={s.done ? "text-green-700" : "underline"}>{s.done ? "✓" : "○"} {s.title}</a></li>)}
        </ul>
      </section>

      <Step n={1} title="Photo and personal details" done={steps[0].done}>
        <form action={saveMyDetails} className="space-y-3">
          <div className="flex items-start gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photoUrl && <img src={photoUrl} alt="Your photo" className="w-24 h-24 rounded-full object-cover border" />}
            <ImageUpload profileId={me.id} kind="selfie" name="photo_path" label={photoUrl ? "Take a new selfie" : "Take a selfie (face the camera, plain background)"} selfie />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <F label="First name" name="first_name" value={p?.first_name} required />
            <F label="Last name" name="last_name" value={p?.last_name} required />
            <F label="Any previous names (comma separated)" name="previous_names" value={(p?.previous_names ?? []).join(", ")} />
            <F label="Mobile number" name="phone" type="tel" value={p?.phone} required />
            <F label="Date of birth" name="date_of_birth" type="date" value={p?.date_of_birth} required />
            <F label="Home postcode" name="postcode" value={p?.postcode} required />
          </div>
          <button className="btn">Save</button>
        </form>
      </Step>

      <Step n={2} title="SIA licence" done={steps[1].done}>
        {(sia ?? []).map((l) => (
          <div key={l.id} className="text-sm flex justify-between border rounded-lg p-2">
            <span>{l.licence_type} · {l.licence_number.replace(/(\d{4})(?=\d)/g, "$1 ")} · expires {uk(l.expires_on)}</span>
            {l.problem ? <span className="text-red-600">{SIA_PROBLEM[l.problem]}. Please call the office.</span> : l.verified_on ? <span className="text-green-700">Checked by the office</span> : (
              <form action={removeMySia.bind(null, l.id)} className="flex gap-2 items-center"><span className="text-amber-700">Waiting for the office to check</span><button className="text-xs underline">remove</button></form>
            )}
          </div>
        ))}
        <form action={addMySia} className="space-y-3">
          <div className="grid sm:grid-cols-3 gap-3">
            <F label="16-digit licence number" name="licence_number" required />
            <div>
              <label className="label">Licence type</label>
              <select name="licence_type" className="input">
                <option>Door Supervisor</option><option>Security Guard</option><option>Public Space Surveillance (CCTV)</option>
                <option>Close Protection</option><option>Key Holding</option><option>Cash and Valuables in Transit</option>
              </select>
            </div>
            <F label="Expiry date" name="expires_on" type="date" required />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <ImageUpload profileId={me.id} kind="sia-front" name="badge_front" label="Photo of the front of your badge" required />
            <ImageUpload profileId={me.id} kind="sia-back" name="badge_back" label="Photo of the back of your badge" />
          </div>
          <button className="btn">Add licence</button>
        </form>
      </Step>

      <Step n={3} title="Addresses for the last 5 years" done={steps[2].done}>
        <p className="text-sm text-slate-600">Start with where you live now, then every previous address going back 5 years. Add as many as you need.</p>
        <AddressCoverage addresses={addresses ?? []} />
        <ul className="text-sm space-y-1">
          {(addresses ?? []).map((a) => (
            <li key={a.id} className="flex justify-between gap-2">
              <span>{a.address}, {a.postcode} · {uk(a.from_date)} to {a.to_date ? uk(a.to_date) : "now"}</span>
              <form action={removeMyAddress.bind(null, a.id)}><button className="text-xs underline">remove</button></form>
            </li>
          ))}
        </ul>
        <form action={addMyAddress} className="grid sm:grid-cols-2 gap-3 items-end">
          <div className="sm:col-span-2"><F label="Address" name="address" required /></div>
          <F label="Postcode" name="postcode" required />
          <F label="Moved in" name="from_date" type="date" required />
          <F label="Moved out (leave blank if you live there now)" name="to_date" type="date" />
          <button className="btn">Add address</button>
        </form>
      </Step>

      <Step n={4} title="Employment and education for the last 5 years" done={steps[3].done}>
        <p className="text-sm text-slate-600">
          List every job, course and self-employment. If you weren&apos;t working or studying for more than a month, add it as a gap and explain why.
          We will contact your referees.
        </p>
        {gaps.length > 0 && (history ?? []).length > 0 && (
          <p className="text-sm text-amber-700">Gaps to fill: {gaps.map((g) => `${g.from.toLocaleDateString("en-GB")} to ${g.to.toLocaleDateString("en-GB")}`).join("; ")}</p>
        )}
        <ul className="text-sm space-y-1">
          {(history ?? []).map((h) => (
            <li key={h.id} className="flex justify-between gap-2 border rounded-lg p-2">
              <span><b>{h.kind === "gap" ? "Gap" : h.organisation}</b>{h.job_title ? ` · ${h.job_title}` : ""} · {uk(h.from_date)} to {h.to_date ? uk(h.to_date) : "now"}{h.gap_explanation ? ` · ${h.gap_explanation}` : ""}</span>
              <form action={removeMyHistory.bind(null, h.id)}><button className="text-xs underline">remove</button></form>
            </li>
          ))}
        </ul>
        <form action={addMyHistory} className="grid sm:grid-cols-2 gap-3 items-end">
          <div>
            <label className="label">What was it?</label>
            <select name="kind" className="input">
              <option value="employment">A job</option><option value="self_employed">Self-employed</option>
              <option value="education">School, college or university</option><option value="gap">A gap (not working or studying)</option>
            </select>
          </div>
          <F label="Employer, school or college" name="organisation" />
          <F label="Job title or course" name="job_title" />
          <F label="Reason for leaving" name="reason_for_leaving" />
          <F label="From" name="from_date" type="date" required />
          <F label="To (blank if current)" name="to_date" type="date" />
          <div className="sm:col-span-2"><F label="If it was a gap, what were you doing?" name="gap_explanation" /></div>
          <F label="Referee or HR contact name" name="referee_name" />
          <F label="Referee email" name="referee_email" type="email" />
          <F label="Referee phone" name="referee_phone" type="tel" />
          <button className="btn">Add</button>
        </form>
      </Step>

      <Step n={5} title="Identity and right to work documents" done={steps[4].done}>
        <p className="text-sm text-slate-600">Take clear photos, or upload PDFs.</p>
        <div className="grid sm:grid-cols-3 gap-4 text-sm">
          <div className="space-y-1"><DocumentUpload profileId={me.id} kind="id" label="Passport or photo driving licence" /><p>{v.id_docs ?? 0} uploaded</p></div>
          <div className="space-y-1"><DocumentUpload profileId={me.id} kind="address" label="Proof of address (bank statement or utility bill, last 3 months)" /><p>{v.address_docs ?? 0} uploaded</p></div>
          <div className="space-y-1"><DocumentUpload profileId={me.id} kind="rtw" label="Right to work (British or Irish passport, or other document)" /><p>{v.rtw_docs ?? 0} uploaded</p></div>
        </div>
        <form action={saveShareCode} className="flex flex-wrap gap-2 items-end">
          <F label="Or your Home Office share code (if you have one)" name="share_code" value={v.rtw_share_code} />
          <button className="btn-secondary">Save share code</button>
        </form>
      </Step>

      <Step n={6} title="Training and certificates" done={steps[5].done}>
        <ul className="text-sm space-y-1">
          {(certs ?? []).map((c) => <li key={c.id}>{c.name}{c.expires_on ? ` · expires ${uk(c.expires_on)}` : ""}</li>)}
        </ul>
        <form action={addMyCertificate} className="grid sm:grid-cols-2 gap-3 items-end">
          <div>
            <label className="label">Certificate</label>
            <input name="name" list="my-cert-names" required className="input" />
            <datalist id="my-cert-names">
              <option value="Emergency First Aid at Work" /><option value="First Aid at Work" /><option value="ACT Awareness" />
              <option value="ACT Security" /><option value="Conflict Management" /><option value="Physical Intervention" />
            </datalist>
          </div>
          <F label="Certificate number" name="reference" />
          <F label="Issued" name="issued_on" type="date" />
          <F label="Expires" name="expires_on" type="date" />
          <ImageUpload profileId={me.id} kind="certificate" name="file_path" label="Photo of the certificate" />
          <button className="btn">Add certificate</button>
        </form>
      </Step>

      <Step n={7} title="Bank details (for your pay)" done={steps[6].done}>
        <form action={saveMyBank} className="grid sm:grid-cols-3 gap-3 items-end">
          <F label="Account number (8 digits)" name="account_number" value={bank?.account_number} required />
          <F label="Sort code (6 digits)" name="sort_code" value={bank?.sort_code} required />
          <F label="Name on the account" name="account_name" value={bank?.account_name} required />
          <button className="btn">Save bank details</button>
        </form>
        <p className="text-xs text-slate-500">Only you and the office admins can see these.</p>
      </Step>

      <Step n={8} title="NI number, passport and next of kin" done={steps[7].done}>
        <p className="text-sm text-slate-600">If you don&apos;t have a passport, leave those boxes blank. Your next of kin is who we&apos;d contact in an emergency.</p>
        <form action={saveMyIdentity} className="space-y-3">
          <IdentityFields value={identity} />
          <button className="btn">Save</button>
        </form>
        <p className="text-xs text-slate-500">The office can see these. Some clients ask for staff details before you can work at their sites, and we may share these with them for that.</p>
      </Step>

      <Step n={9} title="Sign your declarations" done={steps[8].done}>
        {v.declaration_signed_on ? (
          <p className="text-sm text-green-700">Signed on {uk(v.declaration_signed_on)}.</p>
        ) : (
          <form action={signDeclarations} className="space-y-3 text-sm">
            <p>
              <b>Consent to screening.</b> I agree to Elite Support Services carrying out security screening to BS 7858, including
              checks of my identity, right to work, employment and education history, a Basic DBS check, a financial check
              (county court judgments, bankruptcy and IVAs) and sanctions checks, and contacting my referees.
            </p>
            <p>
              <b>Declaration.</b> The information I have given is true and complete. I understand that giving false information
              or leaving anything out may lead to my offer being withdrawn or my employment ending.
            </p>
            <div><label className="label">Unspent criminal convictions (write &quot;None&quot; if you have none)</label><input name="convictions" required className="input" /></div>
            <label className="flex items-center gap-2"><input type="checkbox" name="agree" required /> I agree to both statements above</label>
            <F label="Type your full name to sign" name="full_name" required />
            <button className="btn">Sign and submit</button>
          </form>
        )}
      </Step>
    </div>
  );
}
