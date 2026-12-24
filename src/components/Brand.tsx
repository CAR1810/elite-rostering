export default function Brand({ className = "w-8 h-8 text-xs" }: { className?: string }) {
  return (
    <span className="flex items-center gap-2.5 font-semibold">
      <span className={`grid place-items-center rounded-lg bg-hivis text-slate-900 ${className}`}>ES</span>
      <span className="leading-tight">Elite Rota</span>
    </span>
  );
}
