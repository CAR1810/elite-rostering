"use server";

import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cleanIdentity } from "@/lib/identity";
import { readSheet, toIsoDate } from "@/lib/sheet";

export type ImportResult = { created: string[]; skipped: { row: number; who: string; why: string }[]; warnings: string[] } | null;

const pick = (r: Record<string, string>, ...keys: string[]) => keys.map((k) => r[k]).find((v) => v) ?? "";

export async function importStaff(_: ImportResult, form: FormData): Promise<ImportResult> {
  await requireManager();
  const file = form.get("file") as File | null;
  if (!file || !file.size) return { created: [], skipped: [], warnings: ["Choose a file first."] };
  const rows = await readSheet(file);
  const supabase = await createClient();
  const { data: positions } = await supabase.from("positions").select("id, name");
  const posByName = new Map((positions ?? []).map((p) => [p.name.trim().toLowerCase(), p.id]));
  const result: NonNullable<ImportResult> = { created: [], skipped: [], warnings: [] };
  if (rows.length > 500) return { created: [], skipped: [], warnings: ["Please import at most 500 people at a time."] };

  for (const [i, r] of rows.entries()) {
    const rowNo = i + 2;
    const first = pick(r, "first name", "first_name", "firstname"), last = pick(r, "last name", "last_name", "surname", "lastname");
    const email = pick(r, "email", "email address").toLowerCase();
    const who = `${first} ${last}`.trim() || email || `row ${rowNo}`;
    if (!first || !last) { result.skipped.push({ row: rowNo, who, why: "First and last name are needed" }); continue; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { result.skipped.push({ row: rowNo, who, why: "Missing or invalid email" }); continue; }

    // Dates that are filled in but can't be read are left blank and reported
    const date = (what: string, ...keys: string[]) => {
      const raw = pick(r, ...keys), iso = toIsoDate(raw);
      const ok = iso && !Number.isNaN(Date.parse(iso)) ? iso : null;
      if (raw && !ok) later.push(`${who}: ${what} "${raw}" not understood, use DD/MM/YYYY`);
      return ok;
    };
    const later: string[] = [];
    const dob = date("date of birth", "date of birth", "dob");
    const { data: p, error } = await supabase.from("profiles").insert({
      first_name: first, last_name: last, email,
      phone: pick(r, "phone", "mobile") || null,
      postcode: pick(r, "postcode").toUpperCase() || null,
      default_hourly_rate: pick(r, "hourly rate", "rate") || null,
      date_of_birth: dob,
      role: "officer",
    }).select("id").single();
    if (error) {
      result.skipped.push({ row: rowNo, who, why: error.code === "23505" ? "Already on the system (same email)" : error.message });
      continue;
    }
    result.created.push(who);

    const address = pick(r, "address", "home address"), since = date("address since", "address since", "moved in");
    if (address && since) {
      const { error: e } = await supabase.from("address_history").insert({ profile_id: p.id, address, postcode: pick(r, "postcode").toUpperCase() || null, from_date: since });
      if (e) later.push(`${who}: address not added (${e.message})`);
    } else if (address) later.push(`${who}: address not added (needs an "Address since" date)`);

    const identity = cleanIdentity({
      ni_number: pick(r, "ni number", "national insurance number", "ni") || null,
      passport_number: pick(r, "passport number") || null,
      passport_expires_on: date("passport expiry", "passport expiry", "passport expiry date"),
      passport_country: pick(r, "passport country", "passport country of issue", "country of issue") || null,
      nok_name: pick(r, "next of kin name", "next of kin", "nok name") || null,
      nok_relationship: pick(r, "next of kin relationship", "nok relationship") || null,
      nok_phone: pick(r, "next of kin phone", "nok phone") || null,
      nok_address: pick(r, "next of kin address", "nok address") || null,
    });
    if ("error" in identity) later.push(`${who}: NI number, passport and next of kin not added (${identity.error})`);
    else if (Object.values(identity.values).some(Boolean)) {
      const { error: e } = await supabase.from("staff_identity").insert({ profile_id: p.id, ...identity.values });
      if (e) later.push(`${who}: NI number, passport and next of kin not added (${e.message})`);
    }
    result.warnings.push(...later);

    const roles = pick(r, "roles", "role", "position").split(/[,;/]/).map((s) => s.trim()).filter(Boolean);
    const ids = roles.map((name) => posByName.get(name.toLowerCase())).filter(Boolean) as string[];
    roles.filter((name) => !posByName.has(name.toLowerCase())).forEach((name) => result.warnings.push(`${who}: role "${name}" not recognised`));
    if (ids.length) await supabase.from("profile_positions").insert(ids.map((position_id) => ({ profile_id: p.id, position_id })));

    const sia = pick(r, "sia licence number", "sia number", "sia licence", "sia").replace(/\D/g, "");
    if (sia) {
      const expires = toIsoDate(pick(r, "sia expiry", "sia expiry date", "expiry"));
      const type = pick(r, "sia licence type", "sia type") || roles[0] || "";
      if (sia.length !== 16 || !expires || !type) {
        result.warnings.push(`${who}: SIA licence not added (needs a 16-digit number, a type and an expiry date)`);
      } else {
        const { error: e } = await supabase.from("sia_licences").insert({ profile_id: p.id, licence_number: sia, licence_type: type, expires_on: expires });
        if (e) result.warnings.push(`${who}: SIA licence not added (${e.message})`);
      }
    }
  }
  return result;
}
