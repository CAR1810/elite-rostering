"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/auth";
import { identityFromForm } from "@/lib/identity";

const str = (f: FormData, k: string) => {
  const v = (f.get(k) ?? "").toString().trim();
  return v === "" ? null : v;
};
const digits = (f: FormData, k: string) => str(f, k)?.replace(/\D/g, "") ?? null;
const done = () => revalidatePath("/me/profile");
async function check(p: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await p;
  if (error) throw new Error(error.message);
}

export async function saveMyDetails(form: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  const photo = str(form, "photo_path");
  await check(supabase.from("profiles").update({
    first_name: str(form, "first_name") ?? me.first_name,
    last_name: str(form, "last_name") ?? me.last_name,
    previous_names: (str(form, "previous_names") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    phone: str(form, "phone"),
    date_of_birth: str(form, "date_of_birth"),
    postcode: str(form, "postcode")?.toUpperCase(),
    ...(photo ? { photo_path: photo } : {}),
    updated_at: new Date().toISOString(),
  }).eq("id", me.id));
  done();
}

export async function addMySia(form: FormData) {
  const me = await getMe();
  const number = digits(form, "licence_number");
  if (!number || number.length !== 16) throw new Error("Your SIA licence number is the 16 digits on your badge");
  const supabase = await createClient();
  await check(supabase.from("sia_licences").insert({
    profile_id: me.id,
    licence_number: number,
    licence_type: str(form, "licence_type"),
    expires_on: str(form, "expires_on"),
    badge_photo_path: str(form, "badge_front"),
    badge_back_path: str(form, "badge_back"),
  }));
  done();
}

export async function removeMySia(id: string) {
  const supabase = await createClient();
  await check(supabase.from("sia_licences").delete().eq("id", id));
  done();
}

export async function addMyAddress(form: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  await check(supabase.from("address_history").insert({
    profile_id: me.id, address: str(form, "address"), postcode: str(form, "postcode")?.toUpperCase(),
    from_date: str(form, "from_date"), to_date: str(form, "to_date"),
  }));
  done();
}

export async function removeMyAddress(id: string) {
  const supabase = await createClient();
  await check(supabase.from("address_history").delete().eq("id", id));
  done();
}

export async function addMyHistory(form: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  await check(supabase.from("history_entries").insert({
    profile_id: me.id, kind: str(form, "kind") ?? "employment", organisation: str(form, "organisation"),
    job_title: str(form, "job_title"), from_date: str(form, "from_date"), to_date: str(form, "to_date"),
    reason_for_leaving: str(form, "reason_for_leaving"), gap_explanation: str(form, "gap_explanation"),
    referee_name: str(form, "referee_name"), referee_email: str(form, "referee_email"), referee_phone: str(form, "referee_phone"),
  }));
  done();
}

export async function removeMyHistory(id: string) {
  const supabase = await createClient();
  await check(supabase.from("history_entries").delete().eq("id", id));
  done();
}

export async function addMyCertificate(form: FormData) {
  const me = await getMe();
  const supabase = await createClient();
  await check(supabase.from("staff_certificates").insert({
    profile_id: me.id, name: str(form, "name"), reference: str(form, "reference"),
    issued_on: str(form, "issued_on"), expires_on: str(form, "expires_on"), file_path: str(form, "file_path"),
  }));
  done();
}

export async function saveMyBank(form: FormData) {
  const me = await getMe();
  const account = digits(form, "account_number");
  const sort = digits(form, "sort_code");
  if (!account || account.length !== 8) throw new Error("Account number must be 8 digits");
  if (!sort || sort.length !== 6) throw new Error("Sort code must be 6 digits");
  const supabase = await createClient();
  await check(supabase.from("bank_details").upsert({
    profile_id: me.id, account_number: account, sort_code: sort, account_name: str(form, "account_name"),
    updated_at: new Date().toISOString(),
  }));
  done();
}

export async function saveMyIdentity(form: FormData) {
  const me = await getMe();
  const r = identityFromForm(form);
  if ("error" in r) throw new Error(r.error);
  const supabase = await createClient();
  await check(supabase.from("staff_identity").upsert({ profile_id: me.id, ...r.values, updated_at: new Date().toISOString() }));
  done();
}

export async function saveShareCode(form: FormData) {
  const supabase = await createClient();
  await check(supabase.rpc("set_my_share_code", { code: str(form, "share_code") ?? "" }));
  done();
}

export async function signDeclarations(form: FormData) {
  if (form.get("agree") !== "on") throw new Error("Tick the box to confirm");
  const supabase = await createClient();
  await check(supabase.rpc("sign_my_declarations", { full_name: str(form, "full_name") ?? "", convictions: str(form, "convictions") ?? "" }));
  done();
}
