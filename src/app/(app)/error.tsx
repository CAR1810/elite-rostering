"use client";

// Friendly message instead of the blank "Application error" screen.
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card max-w-lg space-y-3">
      <h1 className="text-lg font-semibold">Sorry, that didn&apos;t work</h1>
      <p className="text-sm text-slate-600">
        Nothing was saved. Go back and try again. If it keeps happening, send the reference below so it can be looked
        into.
      </p>
      {error.digest && <p className="text-xs text-slate-400">Reference: {error.digest}</p>}
      <div className="flex gap-2">
        <button onClick={() => history.back()} className="btn-secondary">Go back</button>
        <button onClick={() => reset()} className="btn">Try again</button>
      </div>
    </div>
  );
}
