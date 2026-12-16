"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireManager } from "@/lib/auth";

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

export async function addClient(form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.from("clients").insert({
    name: str(form, "name"),
    contact_name: str(form, "contact_name"),
    contact_email: str(form, "contact_email"),
    contact_phone: str(form, "contact_phone"),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/clients");
}

export async function addSite(form: FormData) {
  await requireManager();
  const supabase = await createClient();
  const postcode = str(form, "postcode")?.toUpperCase() ?? null;
  const { error } = await supabase.from("sites").insert({
    client_id: str(form, "client_id"),
    name: str(form, "name"),
    address: str(form, "address"),
    postcode,
    clock_radius_m: Number(str(form, "clock_radius_m") ?? 200),
    instructions: str(form, "instructions"),
    default_position_id: str(form, "default_position_id"),
    ...(await locate(postcode)),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/clients");
}
