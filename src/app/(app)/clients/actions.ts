"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireManager } from "@/lib/auth";
import { uniformFromForm } from "@/lib/uniform";
import { jobTypeFromForm } from "@/lib/jobType";

const str = (f: FormData, k: string) => {
  const v = (f.get(k) ?? "").toString().trim();
  return v === "" ? null : v;
};

/** Look up a UK postcode's coordinates (postcodes.io, free, no key). */
async function locate(postcode: string | null) {
  if (!postcode) return { latitude: null, longitude: null };
  try {
    const r = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`);
    const j = await r.json();
    return { latitude: j.result?.latitude ?? null, longitude: j.result?.longitude ?? null };
  } catch {
    return { latitude: null, longitude: null };
  }
}

const clientFields = (form: FormData) => ({
  name: str(form, "name"),
  contact_name: str(form, "contact_name"),
  contact_email: str(form, "contact_email"),
  contact_phone: str(form, "contact_phone"),
});

export async function addClient(form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { data, error } = await supabase.from("clients").insert(clientFields(form)).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/clients/${data.id}`);
}

export async function updateClient(id: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("clients").update({ ...clientFields(form), active: form.get("active") === "on", attendance_emails: form.get("attendance_emails") === "on" }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/clients");
  revalidatePath(`/clients/${id}`);
}

async function siteFields(form: FormData) {
  const postcode = str(form, "postcode")?.toUpperCase() ?? null;
  return {
    name: str(form, "name"),
    address: str(form, "address"),
    postcode,
    clock_radius_m: Number(str(form, "clock_radius_m") ?? 200),
    instructions: str(form, "instructions"),
    uniform: uniformFromForm(form),
    job_type: jobTypeFromForm(form),
    check_call_mins: str(form, "check_call_mins"),
    default_position_id: str(form, "default_position_id"),
    ...(await locate(postcode)),
  };
}

export async function addSite(clientId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("sites").insert({ client_id: clientId, ...(await siteFields(form)) });
  if (error) throw new Error(error.message);
  revalidatePath(`/clients/${clientId}`);
}

export async function updateSite(clientId: string, siteId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("sites").update({ ...(await siteFields(form)), active: form.get("active") === "on" }).eq("id", siteId);
  if (error) throw new Error(error.message);
  revalidatePath(`/clients/${clientId}`);
  redirect(`/clients/${clientId}`);
}

/** Save a site's charge and pay rates: one general row plus optional per-role rows. */
export async function saveSiteRates(clientId: string, siteId: string, form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const keys = ["any", ...form.getAll("position_ids").map(String)];
  const rows = keys.map((k) => ({
    site_id: siteId,
    position_id: k === "any" ? null : k,
    charge_rate: str(form, `charge_${k}`),
    pay_rate: str(form, `pay_${k}`),
  })).filter((r) => r.charge_rate !== null || r.pay_rate !== null);
  const { error: delErr } = await supabase.from("site_rates").delete().eq("site_id", siteId);
  if (delErr) throw new Error(delErr.message);
  if (rows.length) {
    const { error } = await supabase.from("site_rates").insert(rows);
    if (error) throw new Error(error.message);
  }
  revalidatePath(`/clients/${clientId}/sites/${siteId}`);
  redirect(`/clients/${clientId}/sites/${siteId}?rates=saved`);
}
