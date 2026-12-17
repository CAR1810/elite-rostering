import { UNIFORM_ITEMS, splitUniform } from "@/lib/uniform";

/** Tick the usual uniform items, plus anything else in free text. */
export default function UniformPicker({ value, placeholder }: { value?: string | null; placeholder?: string }) {
  const { items, other } = splitUniform(value);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 text-sm">
        {UNIFORM_ITEMS.map((i) => (
          <label key={i} className="flex items-center gap-2"><input type="checkbox" name="uniform_items" value={i} defaultChecked={items.includes(i)} /> {i}</label>
        ))}
      </div>
      <input name="uniform_other" defaultValue={other} className="input" placeholder={placeholder ?? "Anything else, e.g. client-branded tabard provided on site"} />
    </div>
  );
}
