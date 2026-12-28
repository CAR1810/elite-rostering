import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SIA_PROBLEM } from "@/lib/sia";
import { checklist, findGaps, identityDone, profileSteps, shareCodeToCheck } from "@/lib/vetting";
import AddressCoverage from "@/components/AddressCoverage";
import Avatar from "@/components/Avatar";
import IdentityFields from "@/components/IdentityFields";
import PasswordLink from "@/components/PasswordLink";
import RightToWorkForm from "@/components/RightToWorkForm";
import { addAddress, addCertificate, addHistory, addSia, deleteAddress, deleteCertificate, verifySia, saveBank, saveIdentity, saveRightToWork, saveVetting, updateReference, updateStaff } from "../actions";

const uk = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB") : "—");

function Field({ label, name, type = "text", value, required }: { label: string; name: string; type?: string; value?: unknown; required?: boolean }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input name={name} type={type} required={required} defaultValue={(value as string) ?? ""} className="input" />
    </div>
  );
}

export default async function StaffDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireManager();
  const supabase = await createClient();

  const [{ data: p }, { data: positions }, { data: mine }, { data: sia }, { data: vetting }, { data: addresses }, { data: history }, { data: bank }, { data: certs }, { data: identity }] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", id).maybeSingle(),
      supabase.from("positions").select("id, name, requires_sia").order("name"),
      supabase.from("profile_positions").select("position_id").eq("profile_id", id),
      supabase.from("sia_licences").select("*").eq("profile_id", id).order("expires_on", { ascending: false }),
      supabase.from("vetting_files").select("*").eq("profile_id", id).maybeSingle(),
      supabase.from("address_history").select("*").eq("profile_id", id).order("from_date", { ascending: false }),
      supabase.from("history_entries").select("*, reference_requests(*)").eq("profile_id", id).order("from_date", { ascending: false }),
      me.role === "admin" ? supabase.from("bank_details").select("*").eq("profile_id", id).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("staff_certificates").select("*").eq("profile_id", id).order("expires_on"),
      supabase.from("staff_identity").select("*").eq("profile_id", id).maybeSingle(),
    ]);
  if (!p) notFound();

  // Signed links (1 hour) for photos and documents staff have uploaded
  const paths = [
    p.photo_path,
    ...(sia ?? []).flatMap((l) => [l.badge_photo_path, l.badge_back_path]),
    ...(certs ?? []).map((c) => c.file_path),
    ...(vetting?.id_document_paths ?? []), ...(vetting?.proof_of_address_paths ?? []), ...(vetting?.rtw_document_paths ?? []), ...(vetting?.rtw_check_paths ?? []),
  ].filter(Boolean) as string[];
  const signed = paths.length ? (await supabase.storage.from("staff-documents").createSignedUrls(paths, 3600)).data ?? [] : [];
  const url = (path: string | null) => (path ? signed.find((x) => x.path === path)?.signedUrl ?? null : null);
  const docLinks = (list: string[] | null, label: string) => (list ?? []).map((d, i) => (
    <a key={d} href={url(d) ?? "#"} target="_blank" className="underline mr-3">{label} {i + 1}</a>
  ));

  const myPositions = new Set((mine ?? []).map((m) => m.position_id));
  const requiresSia = (positions ?? []).some((pos) => myPositions.has(pos.id) && pos.requires_sia);
  const today = new Date().toISOString().slice(0, 10);
  const hasValidSia = (sia ?? []).some((l) => l.expires_on >= today && l.verified_on);
  const refs = (history ?? []).flatMap((h) => h.reference_requests ?? []);
  const outstanding = refs.filter((r: { status: string }) => r.status !== "received").length;
  const list = checklist(vetting, { addresses: addresses ?? [], history: history ?? [], referencesOutstanding: outstanding, hasValidSia, requiresSia });
  const gaps = findGaps(history ?? []);
  const codeToCheck = shareCodeToCheck(vetting);
  const rtwExpires = vetting?.rtw_expires_on as string | null | undefined;
  const rtwDays = rtwExpires ? Math.round((Date.parse(rtwExpires) - Date.parse(today)) / 864e5) : null;
  const { data: hasBank } = await supabase.rpc("staff_has_bank", { p: id });
  const prof = profileSteps({
    profile: p, siaCount: (sia ?? []).length, addresses: addresses ?? [], history: history ?? [],
    idDocs: (vetting?.id_document_paths ?? []).length, addressDocs: (vetting?.proof_of_address_paths ?? []).length,
    rtwDocs: (vetting?.rtw_document_paths ?? []).length, shareCode: vetting?.rtw_share_code ?? null,
    certCount: (certs ?? []).length, hasBank: Boolean(hasBank), hasIdentity: identityDone(identity), declarationSignedOn: vetting?.declaration_signed_on ?? null,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url(p.photo_path) ? <img src={url(p.photo_path)!} alt="" className="w-20 h-20 rounded-full object-cover border" /> : <Avatar p={p} className="w-20 h-20 text-2xl bg-slate-200" />}
        <div>
          <h1 className="text-2xl font-semibold">{p.first_name} {p.last_name}</h1>
          <div className="flex gap-2 mt-1">
            <PasswordLink profileId={id} hasLogin={Boolean(p.user_id)} firstName={p.first_name} phone={p.phone ?? null} />
            <a href={`/messages/${id}`} className="btn-secondary text-xs self-start">Message</a>
            <a href={`/holidays/${id}`} className="btn-secondary text-xs self-start">Holidays</a>
          </div>
          {vetting?.submitted_on && <p className="text-sm text-slate-600">Submitted their details on {uk(vetting.submitted_on)}{vetting.declaration_name ? `, signed as "${vetting.declaration_name}"` : ""}.</p>}
        </div>
      </div>


      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Profile: what they&apos;ve added</h2>
          <span className="text-sm">{prof.done} of {prof.total} complete{p.user_id ? "" : " · hasn't signed in yet"}</span>
        </div>
        <div className="h-2 bg-slate-100 rounded"><div className="h-2 bg-green-500 rounded" style={{ width: `${(prof.done / prof.total) * 100}%` }} /></div>
        <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <div><b>Email:</b> {p.email ?? "—"}</div>
          <div><b>Mobile:</b> {p.phone ?? "—"}</div>
          <div><b>Date of birth:</b> {uk(p.date_of_birth)}</div>
          <div><b>Postcode:</b> {p.postcode ?? "—"}</div>
        </div>
        <table className="w-full text-sm">
          <tbody>
            {prof.steps.map((st) => (
              <tr key={st.title} className="border-t">
                <td className={`py-1.5 pr-2 ${st.done ? "text-green-700" : "text-red-600"}`}>{st.done ? "✓" : "✗"}</td>
                <td className="py-1.5 pr-4 font-medium">{st.title}</td>
                <td className={`py-1.5 ${st.done ? "text-slate-600" : "text-amber-700"}`}>{st.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500">Details, addresses, history and documents are shown in full further down this page.</p>
      </section>

      <section className="card space-y-2 text-sm">
        <h2 className="font-semibold">Documents uploaded</h2>
        <div><b>Identity:</b> {docLinks(vetting?.id_document_paths, "ID")}{!(vetting?.id_document_paths ?? []).length && "none"}</div>
        <div><b>Proof of address:</b> {docLinks(vetting?.proof_of_address_paths, "Document")}{!(vetting?.proof_of_address_paths ?? []).length && "none"}</div>
        <div><b>Right to work:</b> {docLinks(vetting?.rtw_document_paths, "Document")}{!(vetting?.rtw_document_paths ?? []).length && "none"}{vetting?.rtw_share_code && <> · share code <b>{vetting.rtw_share_code}</b> (<a className="underline" href="#right-to-work">{codeToCheck ? "waiting for you to check" : "checked"}</a>)</>}</div>
      </section>

      {/* BS 7858 checklist */}
      <section className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">BS 7858 vetting checklist</h2>
          <span className="text-sm">{list.done} of {list.total} done · status: <b>{vetting?.status?.replace("_", " ") ?? "not started"}</b></span>
        </div>
        <ul className="grid sm:grid-cols-2 gap-1 text-sm">
          {list.items.map((i) => (
            <li key={i.key} className={i.done ? "text-green-700" : "text-slate-600"}>{i.done ? "✓" : "○"} {i.label}</li>
          ))}
        </ul>
        {gaps.length > 0 && (
          <div className="text-sm text-amber-700">
            Unexplained gaps over 31 days in the last 5 years:{" "}
            {gaps.map((g) => `${g.from.toLocaleDateString("en-GB")} to ${g.to.toLocaleDateString("en-GB")} (${g.days} days)`).join("; ")}.
            Add the employment, education or a gap entry with an explanation.
          </div>
        )}
      </section>

      {/* Details */}
      <form action={updateStaff.bind(null, id)} className="card space-y-4">
        <h2 className="font-semibold">Details</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="First name" name="first_name" value={p.first_name} />
          <Field label="Last name" name="last_name" value={p.last_name} />
          <Field label="Previous names (comma separated)" name="previous_names" value={(p.previous_names ?? []).join(", ")} />
          <Field label="Email" name="email" type="email" value={p.email} />
          <Field label="Phone" name="phone" value={p.phone} />
          <Field label="Date of birth" name="date_of_birth" type="date" value={p.date_of_birth} />
          <Field label="Home postcode" name="postcode" value={p.postcode} />
          <Field label="Hourly rate (£)" name="default_hourly_rate" type="number" value={p.default_hourly_rate} />
          <div>
            <label className="label">Access</label>
            <select name="role" defaultValue={p.role} className="input">
              <option value="officer">Officer</option><option value="manager">Manager</option><option value="admin">Admin</option>
            </select>
          </div>
        </div>
        <div>
          <span className="label">Roles they can work</span>
          <div className="flex flex-wrap gap-4 text-sm">
            {(positions ?? []).map((pos) => (
              <label key={pos.id} className="flex items-center gap-2">
                <input type="checkbox" name="positions" value={pos.id} defaultChecked={myPositions.has(pos.id)} />
                {pos.name}{pos.requires_sia ? " (SIA)" : ""}
              </label>
            ))}
          </div>
        </div>
        <div><label className="label">Notes</label><textarea name="notes" defaultValue={p.notes ?? ""} className="input" rows={2} /></div>
        <fieldset className="space-y-2">
          <legend className="font-medium text-sm">48-hour week opt-out</legend>
          <p className="text-sm text-slate-600">Only fill this in if they&apos;ve signed an agreement to work more than 48 hours a week on average. It must be their choice, and you must keep the signed copy.</p>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Opted out from" name="opt_out_48h_from" type="date" value={p.opt_out_48h_from} />
            <Field label="Ends on (if they cancel it)" name="opt_out_48h_to" type="date" value={p.opt_out_48h_to} />
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={p.active} /> Active</label>
        <p className="text-xs text-slate-500">{p.user_id ? "Has signed in." : "Hasn't signed in yet. They can sign in with the email above."}</p>
        <button className="btn">Save details</button>
      </form>

      <form action={saveIdentity.bind(null, id)} className="card space-y-4">
        <h2 className="font-semibold">NI number, passport and next of kin</h2>
        <IdentityFields value={identity} />
        <button className="btn">Save</button>
      </form>

      {/* SIA */}
      <section className="card space-y-3">
        <h2 className="font-semibold">SIA licences</h2>
        <table className="w-full text-sm">
          <thead className="text-left"><tr><th>Number</th><th>Type</th><th>Expires</th><th>Badge</th><th>Last checked on register</th></tr></thead>
          <tbody>
            {(sia ?? []).map((l) => (
              <tr key={l.id} className="border-t">
                <td className="py-1">{l.licence_number.replace(/(\d{4})(?=\d)/g, "$1 ")}</td><td>{l.licence_type}</td>
                <td className={l.expires_on < today ? "text-red-600" : ""}>{uk(l.expires_on)}</td>
                <td>{url(l.badge_photo_path) && <a className="underline mr-2" target="_blank" href={url(l.badge_photo_path)!}>front</a>}{url(l.badge_back_path) && <a className="underline" target="_blank" href={url(l.badge_back_path)!}>back</a>}</td>
                <td>{l.problem && <span className="pill pill-red mr-2">{SIA_PROBLEM[l.problem]}</span>}{l.verified_on ? uk(l.verified_on) : (
                  <form action={verifySia.bind(null, id, l.id)}><button className="btn-secondary text-xs">I&apos;ve checked it on the register</button></form>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={addSia.bind(null, id)} className="grid sm:grid-cols-5 gap-2 items-end">
          <Field label="16-digit licence number" name="licence_number" />
          <div>
            <label className="label">Type</label>
            <select name="licence_type" className="input">
              <option>Door Supervisor</option><option>Security Guard</option><option>Public Space Surveillance (CCTV)</option>
              <option>Close Protection</option><option>Key Holding</option><option>Cash and Valuables in Transit</option>
            </select>
          </div>
          <Field label="Expiry date" name="expires_on" type="date" />
          <Field label="Checked on SIA register" name="verified_on" type="date" />
          <button className="btn">Add licence</button>
        </form>
        <p className="text-xs text-slate-500">Check licences at <a className="underline" href="https://www.gov.uk/check-a-private-security-licence" target="_blank">the SIA register</a>. After the first check, recheck everyone together under <Link className="underline" href="/staff/sia-checks">SIA licence checks</Link>.</p>
      </section>

      {/* Certificates */}
      <section className="card space-y-3">
        <h2 className="font-semibold">Training and certificates</h2>
        <table className="w-full text-sm">
          <thead className="text-left"><tr><th>Certificate</th><th>Reference</th><th>Issued</th><th>Expires</th><th></th></tr></thead>
          <tbody>
            {(certs ?? []).map((c) => (
              <tr key={c.id} className="border-t">
                <td className="py-1">{c.name}{url(c.file_path) && <> · <a className="underline" target="_blank" href={url(c.file_path)!}>view</a></>}</td><td>{c.reference ?? "—"}</td><td>{uk(c.issued_on)}</td>
                <td className={c.expires_on && c.expires_on < today ? "text-red-600" : ""}>{uk(c.expires_on)}</td>
                <td><form action={deleteCertificate.bind(null, id, c.id)}><button className="text-xs underline">remove</button></form></td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={addCertificate.bind(null, id)} className="grid sm:grid-cols-5 gap-2 items-end">
          <div>
            <label className="label">Certificate</label>
            <input name="name" list="cert-names" required className="input" />
            <datalist id="cert-names">
              <option value="Emergency First Aid at Work" /><option value="First Aid at Work" /><option value="ACT Awareness" />
              <option value="ACT Security" /><option value="Conflict Management" /><option value="Physical Intervention" />
              <option value="Fire Marshal" /><option value="Manual Handling" />
            </datalist>
          </div>
          <Field label="Reference / number" name="reference" />
          <Field label="Issued" name="issued_on" type="date" />
          <Field label="Expires" name="expires_on" type="date" />
          <button className="btn">Add certificate</button>
        </form>
      </section>

      {/* Address history */}
      <section className="card space-y-3">
        <h2 className="font-semibold">Address history (5 years)</h2>
        <p className="text-sm text-slate-600">Add the current address, then each previous one going back 5 years. Add as many as you need.</p>
        <AddressCoverage addresses={addresses ?? []} />
        <ul className="text-sm space-y-1">
          {(addresses ?? []).map((a) => (
            <li key={a.id} className="flex justify-between gap-2">
              <span>{a.address}, {a.postcode} · {uk(a.from_date)} to {a.to_date ? uk(a.to_date) : "now"}</span>
              <form action={deleteAddress.bind(null, id, a.id)}><button className="text-xs underline">remove</button></form>
            </li>
          ))}
        </ul>
        <form action={addAddress.bind(null, id)} className="grid sm:grid-cols-5 gap-2 items-end">
          <div className="sm:col-span-2"><Field label="Address" name="address" required /></div>
          <Field label="Postcode" name="postcode" />
          <Field label="From" name="from_date" type="date" required />
          <Field label="To (blank if current)" name="to_date" type="date" />
          <button className="btn sm:col-start-5">Add address</button>
        </form>
      </section>

      {/* Employment and education history */}
      <section className="card space-y-3">
        <h2 className="font-semibold">Employment, education and gaps (5 years)</h2>
        <div className="space-y-2">
          {(history ?? []).map((h) => {
            const ref = (h.reference_requests ?? [])[0];
            return (
              <div key={h.id} className="border rounded-lg p-3 text-sm space-y-2">
                <div><b>{h.kind === "gap" ? "Gap" : h.organisation}</b> {h.job_title && `· ${h.job_title}`} · {uk(h.from_date)} to {h.to_date ? uk(h.to_date) : "now"}</div>
                {h.reason_for_leaving && <div>Reason for leaving: {h.reason_for_leaving}</div>}
                {h.gap_explanation && <div>Explanation: {h.gap_explanation}</div>}
                {h.referee_email && <div>Referee: {h.referee_name} · {h.referee_email} {h.referee_phone}</div>}
                {ref && (
                  <form action={updateReference.bind(null, id, ref.id)} className="flex flex-wrap gap-2 items-end">
                    <div>
                      <label className="label">Verification</label>
                      <select name="status" defaultValue={ref.status} className="input">
                        <option value="to_send">To send</option><option value="sent">Sent</option><option value="chased">Chased</option>
                        <option value="received">Received / verified</option><option value="unable_to_verify">Unable to verify</option>
                      </select>
                    </div>
                    <div className="grow"><Field label="Notes" name="response_notes" value={ref.response_notes} /></div>
                    <button className="btn-secondary">Update</button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
        <form action={addHistory.bind(null, id)} className="grid sm:grid-cols-3 gap-2 items-end border-t pt-3">
          <div>
            <label className="label">Type</label>
            <select name="kind" className="input">
              <option value="employment">Employment</option><option value="self_employed">Self-employed</option>
              <option value="education">Education</option><option value="gap">Gap (unemployed, travel, etc.)</option>
            </select>
          </div>
          <Field label="Employer or school" name="organisation" />
          <Field label="Job title" name="job_title" />
          <Field label="From" name="from_date" type="date" />
          <Field label="To (blank if current)" name="to_date" type="date" />
          <Field label="Reason for leaving" name="reason_for_leaving" />
          <Field label="Gap explanation" name="gap_explanation" />
          <Field label="Referee name" name="referee_name" />
          <Field label="Referee email" name="referee_email" type="email" />
          <Field label="Referee phone" name="referee_phone" />
          <button className="btn">Add entry</button>
        </form>
      </section>

      {/* Right to work */}
      <section id="right-to-work" className="card space-y-3 scroll-mt-20">
        <h2 className="font-semibold">Right to work check</h2>
        {codeToCheck && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm space-y-2">
            <p className="font-medium text-amber-700">Share code waiting for you to check</p>
            <p>Share code: <b className="select-all">{vetting.rtw_share_code}</b> · Date of birth: <b>{p.date_of_birth ? uk(p.date_of_birth) : "not on their record yet, ask them for it"}</b></p>
            <ol className="list-decimal pl-5 space-y-1">
              <li>Open the Home Office page and enter the share code and date of birth.</li>
              <li>Check the photo is them and that they&apos;re allowed to do the work, including any limit on hours.</li>
              <li>Download the result, then add it below with the expiry date it shows.</li>
            </ol>
            <a className="btn inline-block" target="_blank" rel="noopener noreferrer" href="https://right-to-work.service.gov.uk/rtw-view">Check on the Home Office website</a>
          </div>
        )}
        {vetting?.rtw_checked_on ? (
          <div className="text-sm space-y-1">
            <p>
              {codeToCheck ? "Last checked" : "Checked"} on {uk(vetting.rtw_checked_on)}.{" "}
              {rtwDays === null ? "No time limit."
                : <span className={rtwDays < 0 ? "text-red-600 font-medium" : rtwDays <= 90 ? "text-amber-700 font-medium" : ""}>{rtwDays < 0 ? `Expired ${uk(rtwExpires!)}.` : `Expires ${uk(rtwExpires!)} (${rtwDays} days).`}</span>}
            </p>
            {(vetting.rtw_check_paths ?? []).length > 0 && <p><b>Check documents:</b> {docLinks(vetting.rtw_check_paths, "Document")}</p>}
          </div>
        ) : !codeToCheck && <p className="text-sm text-slate-600">Not checked yet. British and Irish citizens don&apos;t have a share code, so check their passport instead. For anyone else, ask for a share code.</p>}
        {/* Remounts when a new code arrives or a check is saved, so the fields never show old values */}
        <RightToWorkForm key={`${vetting?.rtw_share_code}|${vetting?.rtw_checked_code}|${vetting?.rtw_checked_on}|${rtwExpires}|${(vetting?.rtw_check_paths ?? []).length}`}
          profileId={id} action={saveRightToWork.bind(null, id)} today={today}
          shareCode={vetting?.rtw_share_code ?? ""} checkedCode={vetting?.rtw_checked_code ?? ""} documentType={vetting?.rtw_document_type ?? ""}
          checkedOn={vetting?.rtw_checked_on ?? ""} expiresOn={rtwExpires ?? ""} />
      </section>

      {/* Checks */}
      <form action={saveVetting.bind(null, id)} className="card space-y-4">
        <h2 className="font-semibold">Checks and sign-off</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="ID document seen (e.g. passport)" name="id_document_type" value={vetting?.id_document_type} />
          <Field label="Basic DBS certificate number" name="dbs_certificate_number" value={vetting?.dbs_certificate_number} />
          <Field label="DBS issued on" name="dbs_issued_on" type="date" value={vetting?.dbs_issued_on} />
          <Field label="DBS result" name="dbs_result" value={vetting?.dbs_result} />
          <Field label="Convictions declared by officer" name="convictions_declared" value={vetting?.convictions_declared} />
          <Field label="Financial check on" name="financial_checked_on" type="date" value={vetting?.financial_checked_on} />
          <Field label="Financial check result" name="financial_result" value={vetting?.financial_result} />
          <Field label="Sanctions / PEP check on" name="sanctions_checked_on" type="date" value={vetting?.sanctions_checked_on} />
          <Field label="Sanctions result" name="sanctions_result" value={vetting?.sanctions_result} />
          <Field label="Consent signed on" name="consent_signed_on" type="date" value={vetting?.consent_signed_on} />
          <Field label="Declaration signed on" name="declaration_signed_on" type="date" value={vetting?.declaration_signed_on} />
          <Field label="Interview on" name="interview_on" type="date" value={vetting?.interview_on} />
          <Field label="Conditional employment until" name="conditional_until" type="date" value={vetting?.conditional_until} />
          <Field label="Last annual re-screen" name="last_rescreened_on" type="date" value={vetting?.last_rescreened_on} />
        </div>
        <div><label className="label">Interview notes</label><textarea name="interview_notes" defaultValue={vetting?.interview_notes ?? ""} className="input" rows={2} /></div>
        <div className="flex items-end gap-3">
          <div>
            <label className="label">Screening status</label>
            <select name="status" defaultValue={vetting?.status ?? "in_progress"} className="input">
              <option value="not_started">Not started</option><option value="in_progress">In progress</option>
              <option value="conditional">Conditional employment</option><option value="complete">Complete (signed off)</option>
              <option value="failed">Failed</option>
            </select>
          </div>
          <button className="btn">Save checks</button>
        </div>
        {vetting?.approved_on && <p className="text-xs text-slate-500">Signed off on {uk(vetting.approved_on)}.</p>}
      </form>

      {/* Bank details: admins only */}
      {me.role === "admin" && (
        <form action={saveBank.bind(null, id)} className="card space-y-3">
          <h2 className="font-semibold">Bank details <span className="text-xs font-normal text-slate-500">(admins only)</span></h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Account number (8 digits)" name="account_number" value={bank?.account_number} />
            <Field label="Sort code (6 digits)" name="sort_code" value={bank?.sort_code} />
            <Field label="Name on account" name="account_name" value={bank?.account_name} />
          </div>
          <button className="btn">Save bank details</button>
        </form>
      )}
    </div>
  );
}
