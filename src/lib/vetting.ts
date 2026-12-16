// BS 7858 vetting checklist and history checks.

export type HistoryEntry = { kind: string; from_date: string; to_date: string | null; gap_explanation: string | null };
export type Address = { from_date: string; to_date: string | null };

const DAY = 864e5;
const toTime = (d: string | null) => (d ? Date.parse(d) : Date.now());

/** Gaps over 31 days in the last 5 years that are not covered by any entry. */
export function findGaps(entries: HistoryEntry[], years = 5) {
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
export function coversYears(spans: { from_date: string; to_date: string | null }[], years = 5) {
  return findGaps(spans.map((s) => ({ ...s, kind: "x", gap_explanation: null })), years).length === 0;
}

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
