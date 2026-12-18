export const UNIFORM_ITEMS = [
  "Black suit", "White shirt", "Black tie", "Black trousers", "Black shoes or boots",
  "Hi-vis vest", "Company jacket", "Company polo shirt", "Black jumper", "SIA badge on display",
  "Body-worn camera", "Radio and earpiece", "Black combats", "Black polo", "Plain black jacket (outdoors)",
];

/** Turn the picked items and free text from a form into one uniform description. */
export function uniformFromForm(form: FormData) {
  const items = form.getAll("uniform_items").map(String);
  const other = (form.get("uniform_other") ?? "").toString().trim();
  const all = [...items, ...(other ? [other] : [])];
  return all.length ? all.join("; ") : null;
}

/** Split a saved description back into ticked items and the rest. */
export function splitUniform(text: string | null | undefined) {
  const parts = (text ?? "").split(";").map((p) => p.trim()).filter(Boolean);
  return { items: parts.filter((p) => UNIFORM_ITEMS.includes(p)), other: parts.filter((p) => !UNIFORM_ITEMS.includes(p)).join("; ") };
}
