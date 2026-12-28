// BS 7858 vetting checklist and history checks.

export type HistoryEntry = { kind: string; from_date: string; to_date: string | null; gap_explanation: string | null };
export type Address = { from_date: string; to_date: string | null };

const DAY = 864e5;
const toTime = (d: string | null) => (d ? Date.parse(d) : Date.now());

/** Gaps over 31 days in the last 5 years that are not covered by any entry. */
export function findGaps(entries: Address[], years = 5) {
  const start = Date.now() - years * 365.25 * DAY;
  const spans = entries
    .map((e) => [Math.max(toTime(e.from_date), start), toTime(e.to_date)] as const)
    .filter(([a, b]) => b > start && b >= a)
    .sort((x, y) => x[0] - y[0]);
  const gaps: { from: Date; to: Date; days: number }[] = [];
  let cursor = start;
  for (const [a, b] of spans) {
    if (a - cursor > 31 * DAY) gaps.push({ from: new Date(cursor), to: new Date(a), days: Math.round((a - cursor) / DAY) });
    cursor = Math.max(cursor, b);
  }
  if (Date.now() - cursor > 31 * DAY) gaps.push({ from: new Date(cursor), to: new Date(), days: Math.round((Date.now() - cursor) / DAY) });
  return gaps;
}

/** True when the entries reach back the full period with no gap over 31 days. */
export function coversYears(spans: Address[], years = 5) {
  return findGaps(spans, years).length === 0;
}

/** True when there's a share code the office hasn't checked with the Home Office yet. */
export const shareCodeToCheck = (v: { rtw_share_code?: string | null; rtw_checked_code?: string | null } | null | undefined) =>
  Boolean(v?.rtw_share_code && v.rtw_share_code !== v.rtw_checked_code);

export type Vetting = Record<string, unknown>;

export function checklist(v: Vetting | null, opts: {
  addresses: Address[];
  history: HistoryEntry[];
  referencesOutstanding: number;
  hasValidSia: boolean;
  requiresSia: boolean;
}) {
  const has = (k: string) => Boolean(v && v[k]);
  const items = [
    { key: "identity", label: "Identity documents checked", done: has("id_document_type") },
    { key: "address", label: "5 years of address history", done: coversYears(opts.addresses) },
    { key: "rtw", label: "Right to work checked", done: has("rtw_checked_on") },
    { key: "history", label: "5 years of employment and education history, gaps over 31 days explained", done: coversYears(opts.history) },
    { key: "references", label: "All history verified (references received)", done: opts.history.length > 0 && opts.referencesOutstanding === 0 },
    { key: "dbs", label: "Basic DBS certificate recorded", done: has("dbs_certificate_number") },
    { key: "financial", label: "Financial check (CCJs, bankruptcy, IVA)", done: has("financial_checked_on") },
    { key: "sanctions", label: "Sanctions and PEP check", done: has("sanctions_checked_on") },
    { key: "forms", label: "Signed consent and declaration", done: has("consent_signed_on") && has("declaration_signed_on") },
    { key: "interview", label: "Interview recorded", done: has("interview_on") },
    ...(opts.requiresSia ? [{ key: "sia", label: "Valid SIA licence verified on the register", done: opts.hasValidSia }] : []),
  ];
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}

/** NI number and an emergency contact are needed from everyone; not everyone has a passport. */
export const identityDone = (i: { ni_number?: string | null; nok_name?: string | null; nok_phone?: string | null } | null | undefined) =>
  Boolean(i?.ni_number && i.nok_name && i.nok_phone);

/** The nine things a staff member fills in on "My profile", and whether each is done. */
export function profileSteps(d: {
  profile: { photo_path?: string | null; phone?: string | null; date_of_birth?: string | null } | null;
  siaCount: number;
  addresses: Address[];
  history: HistoryEntry[];
  idDocs: number; addressDocs: number; rtwDocs: number; shareCode: string | null;
  certCount: number;
  hasBank: boolean;
  hasIdentity: boolean;
  declarationSignedOn: string | null;
}) {
  const missingDetails = [
    !d.profile?.photo_path && "selfie",
    !d.profile?.phone && "mobile number",
    !d.profile?.date_of_birth && "date of birth",
  ].filter(Boolean) as string[];
  const steps = [
    { title: "Photo and personal details", done: missingDetails.length === 0, detail: missingDetails.length ? `Missing ${missingDetails.join(", ")}` : "Done" },
    { title: "SIA licence and badge photo", done: d.siaCount > 0, detail: d.siaCount ? `${d.siaCount} added` : "Not added" },
    { title: "Addresses for 5 years", done: coversYears(d.addresses), detail: d.addresses.length ? (coversYears(d.addresses) ? `${d.addresses.length} addresses, 5 years covered` : `${d.addresses.length} added, doesn't cover 5 years yet`) : "None added" },
    { title: "Employment and education for 5 years", done: coversYears(d.history), detail: d.history.length ? (coversYears(d.history) ? `${d.history.length} entries, no gaps` : `${d.history.length} added, ${findGaps(d.history).length} gap(s) over 31 days`) : "None added" },
    { title: "ID, proof of address and right to work", done: d.idDocs > 0 && d.addressDocs > 0 && (d.rtwDocs > 0 || Boolean(d.shareCode)),
      detail: [d.idDocs ? "ID ✓" : "ID missing", d.addressDocs ? "proof of address ✓" : "proof of address missing", d.rtwDocs || d.shareCode ? "right to work ✓" : "right to work missing"].join(", ") },
    { title: "Training and certificates", done: d.certCount > 0, detail: d.certCount ? `${d.certCount} added` : "None added" },
    { title: "Bank details", done: d.hasBank, detail: d.hasBank ? "Added" : "Not added" },
    { title: "NI number and next of kin", done: d.hasIdentity, detail: d.hasIdentity ? "Added" : "NI number, next of kin name or phone missing" },
    { title: "Signed consent and declaration", done: Boolean(d.declarationSignedOn), detail: d.declarationSignedOn ? `Signed ${new Date(d.declarationSignedOn).toLocaleDateString("en-GB")}` : "Not signed" },
  ];
  return { steps, done: steps.filter((s) => s.done).length, total: steps.length };
}
