// NI number, passport and next of kin: reading and tidying form or spreadsheet values.

export type Identity = {
  ni_number: string | null;
  passport_number: string | null; passport_expires_on: string | null; passport_country: string | null;
  nok_name: string | null; nok_relationship: string | null; nok_phone: string | null; nok_address: string | null;
};

export const IDENTITY_COLUMNS = "ni_number, passport_number, passport_expires_on, passport_country, nok_name, nok_relationship, nok_phone, nok_address";

/** Browser check for an NI number, allowing spaces and lower case. */
export const NI_PATTERN = "\\s*([A-Za-z]\\s*){2}([0-9]\\s*){6}[A-Da-d]\\s*";

/** Tidies the values, or returns an error to show the person. */
export function cleanIdentity(raw: Record<keyof Identity, string | null>): { values: Identity } | { error: string } {
  const squash = (v: string | null) => v?.replace(/[\s-]/g, "").toUpperCase() || null;
  const values = { ...raw, ni_number: squash(raw.ni_number), passport_number: squash(raw.passport_number) };
  if (values.ni_number && !/^[A-Z]{2}\d{6}[A-D]$/.test(values.ni_number)) return { error: "NI number should look like QQ 12 34 56 C" };
  if (values.passport_number && !/^[A-Z0-9]{5,20}$/.test(values.passport_number)) return { error: "Passport number should only have letters and numbers" };
  return { values };
}

export function identityFromForm(form: FormData) {
  const v = (k: string) => (form.get(k) ?? "").toString().trim() || null;
  return cleanIdentity({
    ni_number: v("ni_number"), passport_number: v("passport_number"), passport_expires_on: v("passport_expires_on"),
    passport_country: v("passport_country"), nok_name: v("nok_name"), nok_relationship: v("nok_relationship"),
    nok_phone: v("nok_phone"), nok_address: v("nok_address"),
  });
}

export const formatNi = (ni: string | null | undefined) => (ni ? ni.replace(/^(..)(..)(..)(..)(.)$/, "$1 $2 $3 $4 $5") : "");
