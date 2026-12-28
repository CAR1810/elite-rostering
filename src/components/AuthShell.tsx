import Brand from "./Brand";

/** Sign-in pages: the form beside the front of a security jacket, with its reflective tape. */
export default function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex flex-col md:grid md:grid-cols-2 bg-white">
      <div className="on-dark relative overflow-hidden bg-slate-900 text-white h-52 md:h-auto shrink-0">
        <svg aria-hidden className="absolute inset-0 w-full h-full" viewBox="0 0 600 900" preserveAspectRatio="xMidYMax slice">
          <defs>
            <pattern id="weave" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="8" height="8" fill="#cfd4dc" /><path d="M0 0h8M0 0v8" stroke="#b4bbc7" strokeWidth="1.5" />
            </pattern>
          </defs>
          <path d="M300 0v900" stroke="#05070b" strokeWidth="3" />
          <path d="M306 0v900" stroke="#2a3140" strokeWidth="1.5" />
          {[120, 424].map((x) => (
            <g key={x}><rect x={x} width="56" height="720" fill="var(--color-hivis)" /><rect x={x + 14} width="28" height="720" fill="url(#weave)" /></g>
          ))}
          <rect y="700" width="600" height="72" fill="var(--color-hivis)" /><rect y="718" width="600" height="36" fill="url(#weave)" />
          <path d="M300 696v80" stroke="#11151e" strokeWidth="4" />
        </svg>
      </div>
      <div className="flex grow md:items-center justify-center p-6 pt-8 md:p-10">
        <div className="w-full max-w-sm space-y-6">
          <Brand className="w-9 h-9 text-sm" />
          <div>
            <h1 className="text-2xl font-semibold">{title}</h1>
            <p className="text-sm text-slate-600 mt-1">Shifts, clocking in and timesheets for Elite Support Services</p>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}
