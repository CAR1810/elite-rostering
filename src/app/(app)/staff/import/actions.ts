"use server";

import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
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

    const { data: p, error } = await supabase.from("profiles").insert({
      first_name: first, last_name: last, email,
      phone: pick(r, "phone", "mobile") || null,
      postcode: pick(r, "postcode").toUpperCase() || null,
      default_hourly_rate: pick(r, "hourly rate", "rate") || null,
      role: "officer",
    }).select("id").single();
    if (error) {
      result.skipped.push({ row: rowNo, who, why: error.code === "23505" ? "Already on the system (same email)" : error.message });
      continue;
    }
    result.created.push(who);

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
