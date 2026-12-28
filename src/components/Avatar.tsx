/** Initials in a circle. Decorative: the name is always written next to it. */
export default function Avatar({ p, className = "w-8 h-8 text-xs" }: { p: { first_name?: string | null; last_name?: string | null }; className?: string }) {
  return (
    <span aria-hidden className={`grid place-items-center shrink-0 rounded-full bg-slate-100 font-medium text-slate-600 ${className}`}>
      {(p.first_name?.[0] ?? "") + (p.last_name?.[0] ?? "")}
    </span>
  );
}
