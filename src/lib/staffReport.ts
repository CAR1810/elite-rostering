import type { SupabaseClient } from "@supabase/supabase-js";
import { SIA_PROBLEM } from "@/lib/sia";
import { formatNi, IDENTITY_COLUMNS, type Identity } from "@/lib/identity";
import { londonDate } from "@/lib/time";

// Details that can go in a staff information report for a client.
// Bank details, pay, notes and criminal record results are left out on purpose.
export const REPORT_GROUPS: { title: string; fields: { key: string; label: string; standard?: boolean }[] }[] = [
  { title: "Personal", fields: [
    { key: "full_name", label: "Full name", standard: true },
    { key: "date_of_birth", label: "Date of birth", standard: true },
    { key: "ni_number", label: "NI number", standard: true },
    { key: "address", label: "Address", standard: true },
    { key: "postcode", label: "Postcode", standard: true },
    { key: "phone", label: "Phone" },
    { key: "email", label: "Email" },
    { key: "roles", label: "Roles" },
  ] },
  { title: "SIA and screening", fields: [
    { key: "sia_number", label: "SIA badge number", standard: true },
    { key: "sia_type", label: "SIA licence type" },
    { key: "sia_expiry", label: "SIA expiry", standard: true },
    { key: "sia_checked", label: "SIA checked on register" },
    { key: "screening", label: "BS 7858 screening" },
    { key: "certificates", label: "Training certificates" },
  ] },
  { title: "Passport", fields: [
    { key: "passport_number", label: "Passport number", standard: true },
    { key: "passport_expiry", label: "Passport expiry", standard: true },
    { key: "passport_country", label: "Passport country of issue", standard: true },
  ] },
  { title: "Next of kin", fields: [
    { key: "nok_name", label: "Next of kin name", standard: true },
    { key: "nok_relationship", label: "Next of kin relationship", standard: true },
    { key: "nok_phone", label: "Next of kin phone", standard: true },
    { key: "nok_address", label: "Next of kin address", standard: true },
  ] },
];
export const REPORT_FIELDS = REPORT_GROUPS.flatMap((g) => g.fields);
export const fieldLabel = (key: string) => REPORT_FIELDS.find((f) => f.key === key)?.label ?? key;

export type ReportPerson = { id: string; name: string; active: boolean; siaExpired: boolean; values: Record<string, string> };

const uk = (d: string | null | undefined) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const SCREENING: Record<string, string> = {
  not_started: "Not started", in_progress: "In progress", conditional: "Conditional", complete: "Complete", failed: "Not cleared",
};
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

type Licence = { licence_number: string; licence_type: string; expires_on: string; verified_on: string | null; problem: string | null };
type Row = {
  id: string; first_name: string; last_name: string; date_of_birth: string | null; email: string | null; phone: string | null; postcode: string | null; active: boolean;
  profile_positions: { positions: { name: string } | null }[];
  sia_licences: Licence[];
  address_history: { address: string; postcode: string | null; from_date: string; to_date: string | null }[];
  staff_certificates: { name: string; expires_on: string | null }[];
  vetting_files: { status: string } | { status: string }[] | null;
  staff_identity: Identity | Identity[] | null;
};

/** Every report detail for the given staff (or everyone), ready to show, sorted by surname. */
export async function loadReportPeople(supabase: SupabaseClient, ids?: string[]): Promise<ReportPerson[]> {
  const select = `id, first_name, last_name, date_of_birth, email, phone, postcode, active, profile_positions(positions(name)),
    sia_licences!sia_licences_profile_id_fkey(licence_number, licence_type, expires_on, verified_on, problem),
    address_history(address, postcode, from_date, to_date), staff_certificates(name, expires_on),
    vetting_files!vetting_files_profile_id_fkey(status), staff_identity(${IDENTITY_COLUMNS})`;
  // Ask for people in batches so a long list of ids doesn't make the request too long
  const batches: (string[] | null)[] = ids ? [] : [null];
  for (let i = 0; ids && i < ids.length; i += 100) batches.push(ids.slice(i, i + 100));
  const results = await Promise.all(batches.map((b) => {
    const q = supabase.from("profiles").select(select);
    return b ? q.in("id", b) : q;
  }));
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  const rows = results.flatMap((r) => (r.data ?? []) as unknown as Row[])
    .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name));

  const today = londonDate(new Date());
  return rows.map((r) => {
    const identity = one(r.staff_identity);
    // In-date licences, or the latest expired one if there are none
    const licences = [...r.sia_licences].sort((a, b) => b.expires_on.localeCompare(a.expires_on));
    const inDate = licences.filter((l) => l.expires_on >= today);
    const sia = inDate.length ? inDate : licences.slice(0, 1);
    const each = (f: (l: Licence) => string) => sia.map(f).join("; ");
    const current = [...r.address_history].sort((a, b) => Number(!b.to_date) - Number(!a.to_date) || b.from_date.localeCompare(a.from_date))[0];
    const name = `${r.first_name} ${r.last_name}`.trim();
    return {
      id: r.id, name, active: r.active, siaExpired: licences.length > 0 && !inDate.length,
      values: {
        full_name: name,
        date_of_birth: uk(r.date_of_birth),
        ni_number: formatNi(identity?.ni_number),
        address: current?.address ?? "",
        postcode: current?.postcode ?? r.postcode ?? "",
        phone: r.phone ?? "",
        email: r.email ?? "",
        roles: r.profile_positions.map((p) => p.positions?.name).filter(Boolean).join(", "),
        sia_number: each((l) => l.licence_number.replace(/(\d{4})(?=\d)/g, "$1 ")),
        sia_type: each((l) => l.licence_type),
        sia_expiry: each((l) => `${uk(l.expires_on)}${l.expires_on < today ? " (expired)" : ""}`),
        sia_checked: each((l) => (l.problem ? SIA_PROBLEM[l.problem] : l.verified_on ? uk(l.verified_on) : "Not checked")),
        screening: SCREENING[one(r.vetting_files)?.status ?? "not_started"] ?? "",
        certificates: r.staff_certificates.map((c) => (c.expires_on ? `${c.name} (expires ${uk(c.expires_on)})` : c.name)).join("; "),
        passport_number: identity?.passport_number ?? "",
        passport_expiry: identity?.passport_expires_on ? `${uk(identity.passport_expires_on)}${identity.passport_expires_on < today ? " (expired)" : ""}` : "",
        passport_country: identity?.passport_country ?? "",
        nok_name: identity?.nok_name ?? "",
        nok_relationship: identity?.nok_relationship ?? "",
        nok_phone: identity?.nok_phone ?? "",
        nok_address: identity?.nok_address ?? "",
      },
    };
  });
}
