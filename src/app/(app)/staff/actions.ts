"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireManager } from "@/lib/auth";

const str = (f: FormData, k: string) => {
  const v = (f.get(k) ?? "").toString().trim();
  return v === "" ? null : v;
};
const digits = (f: FormData, k: string) => str(f, k)?.replace(/\D/g, "") ?? null;

async function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function createStaff(form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .insert({
      first_name: str(form, "first_name"),
      last_name: str(form, "last_name"),
      email: str(form, "email")?.toLowerCase(),
      phone: str(form, "phone"),
      postcode: str(form, "postcode")?.toUpperCase(),
      role: str(form, "role") ?? "officer",
      date_of_birth: str(form, "date_of_birth"),
      default_hourly_rate: str(form, "default_hourly_rate"),
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    // Someone with this email is already on the system: send the manager to their record.
    const email = str(form, "email")?.toLowerCase() ?? "";
    const { data: existing } = await supabase.from("profiles").select("id, first_name, last_name").eq("email", email).maybeSingle();
    const q = new URLSearchParams({
      error: `${email} is already on the system${existing ? ` as ${existing.first_name} ${existing.last_name}`.trimEnd() : ""}. Each person needs their own email address.`,
      ...(existing ? { existing: existing.id } : {}),
      first_name: str(form, "first_name") ?? "", last_name: str(form, "last_name") ?? "", phone: str(form, "phone") ?? "",
    });
    redirect(`/staff/new?${q}`);
  }
  await fail(error);
  redirect(`/staff/${data!.id}`);
}

export async function updateStaff(id: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      first_name: str(form, "first_name"),
      last_name: str(form, "last_name"),
      previous_names: (str(form, "previous_names") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      email: str(form, "email")?.toLowerCase(),
      phone: str(form, "phone"),
      postcode: str(form, "postcode")?.toUpperCase(),
      role: str(form, "role") ?? "officer",
      date_of_birth: str(form, "date_of_birth"),
      default_hourly_rate: str(form, "default_hourly_rate"),
      notes: str(form, "notes"),
      active: form.get("active") === "on",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  await fail(error);
  const positions = form.getAll("positions").map(String);
  await supabase.from("profile_positions").delete().eq("profile_id", id);
  if (positions.length) {
    await fail((await supabase.from("profile_positions").insert(positions.map((p) => ({ profile_id: id, position_id: p })))).error);
  }
  revalidatePath(`/staff/${id}`);
}

export async function saveBank(id: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const account = digits(form, "account_number");
  const sort = digits(form, "sort_code");
  if (account && account.length !== 8) throw new Error("Account number must be 8 digits");
  if (sort && sort.length !== 6) throw new Error("Sort code must be 6 digits");
  const { error } = await supabase.from("bank_details").upsert({
    profile_id: id,
    account_number: account,
    sort_code: sort,
    account_name: str(form, "account_name"),
    updated_at: new Date().toISOString(),
  });
  await fail(error);
  revalidatePath(`/staff/${id}`);
}

export async function addSia(id: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const number = digits(form, "licence_number");
  if (!number || number.length !== 16) throw new Error("SIA licence number must be 16 digits");
  const { error } = await supabase.from("sia_licences").insert({
    profile_id: id,
    licence_number: number,
    licence_type: str(form, "licence_type"),
    expires_on: str(form, "expires_on"),
    verified_on: str(form, "verified_on"),
  });
  await fail(error);
  revalidatePath(`/staff/${id}`);
}

export async function addAddress(id: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  await fail((await supabase.from("address_history").insert({
    profile_id: id,
    address: str(form, "address"),
    postcode: str(form, "postcode")?.toUpperCase(),
    from_date: str(form, "from_date"),
    to_date: str(form, "to_date"),
  })).error);
  revalidatePath(`/staff/${id}`);
}

export async function addHistory(id: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("history_entries").insert({
    profile_id: id,
    kind: str(form, "kind") ?? "employment",
    organisation: str(form, "organisation"),
    job_title: str(form, "job_title"),
    from_date: str(form, "from_date"),
    to_date: str(form, "to_date"),
    reason_for_leaving: str(form, "reason_for_leaving"),
    gap_explanation: str(form, "gap_explanation"),
    referee_name: str(form, "referee_name"),
    referee_email: str(form, "referee_email"),
    referee_phone: str(form, "referee_phone"),
  });
  await fail(error);
  revalidatePath(`/staff/${id}`);
}

export async function updateReference(staffId: string, refId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const status = str(form, "status") ?? "to_send";
  const now = new Date().toISOString();
  await fail((await supabase.from("reference_requests").update({
    status,
    response_notes: str(form, "response_notes"),
    ...(status === "sent" ? { sent_at: now } : {}),
    ...(status === "chased" ? { last_chased_at: now } : {}),
    ...(status === "received" ? { received_at: now } : {}),
  }).eq("id", refId)).error);
  revalidatePath(`/staff/${staffId}`);
}

const VETTING_FIELDS = [
  "id_document_type", "rtw_document_type", "rtw_share_code", "rtw_checked_on", "rtw_expires_on",
  "dbs_certificate_number", "dbs_issued_on", "dbs_result", "convictions_declared",
  "financial_checked_on", "financial_result", "sanctions_checked_on", "sanctions_result",
  "consent_signed_on", "declaration_signed_on", "interview_on", "interview_notes",
  "conditional_until", "last_rescreened_on",
] as const;

export async function saveVetting(id: string, form: FormData) {
  const me = await requireManager();
  const supabase = await createClient();
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const f of VETTING_FIELDS) update[f] = str(form, f);
  update.status = str(form, "status") ?? "in_progress";
  if (update.status === "complete") {
    update.approved_by = me.id;
    update.approved_on = new Date().toISOString().slice(0, 10);
  }
  if (update.rtw_checked_on) update.rtw_checked_by = me.id;
  if (update.financial_checked_on) update.financial_reviewed_by = me.id;
  if (update.interview_on) update.interviewer_id = me.id;
  await fail((await supabase.from("vetting_files").update(update).eq("profile_id", id)).error);
  revalidatePath(`/staff/${id}`);
}

export async function addCertificate(id: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  await fail((await supabase.from("staff_certificates").insert({
    profile_id: id,
    name: str(form, "name"),
    issued_on: str(form, "issued_on"),
    expires_on: str(form, "expires_on"),
    reference: str(form, "reference"),
  })).error);
  revalidatePath(`/staff/${id}`);
}

export async function deleteCertificate(staffId: string, certId: string) {
  await requireManager();
  const supabase = await createClient();
  await fail((await supabase.from("staff_certificates").delete().eq("id", certId)).error);
  revalidatePath(`/staff/${staffId}`);
}

export async function verifySia(staffId: string, licenceId: string) {
  const me = await requireManager();
  const supabase = await createClient();
  await fail((await supabase.from("sia_licences")
    .update({ verified_on: new Date().toISOString().slice(0, 10), verified_by: me.id })
    .eq("id", licenceId)).error);
  revalidatePath(`/staff/${staffId}`);
}

/** Email a staff member a sign-in link (works from any device, unlike a self-requested link). */
export async function sendSignInLink(id: string) {
  const me = await requireManager();
  const supabase = await createClient();
  const { data: p } = await supabase.from("profiles").select("email").eq("id", id).single();
  if (!p?.email) redirect(`/staff/${id}?invite=no-email`);
  const { headers } = await import("next/headers");
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const { createClient: createPlainClient } = await import("@supabase/supabase-js");
  const mailer = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false },
  });
  const { error } = await mailer.auth.signInWithOtp({ email: p!.email!, options: { emailRedirectTo: `${origin}/auth/callback` } });
  await supabase.from("sign_in_invites").insert({ profile_id: id, sent_by: me.id, error: error?.message ?? null });
  redirect(`/staff/${id}?invite=${error ? encodeURIComponent(error.message) : "sent"}`);
}
