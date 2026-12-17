"use client";

import Link from "next/link";
import { useActionState } from "react";
import { importStaff, type ImportResult } from "./actions";

export default function ImportForm() {
  const [result, action, pending] = useActionState<ImportResult, FormData>(importStaff, null);
  return (
    <div className="space-y-4">
      <form action={action} className="card space-y-3">
        <input type="file" name="file" accept=".xlsx,.csv" required className="text-sm" />
        <button className="btn" disabled={pending}>{pending ? "Importing..." : "Import staff"}</button>
      </form>
      {result && (
        <div className="card space-y-2 text-sm">
          <p className="font-semibold text-green-700">{result.created.length} staff added.</p>
          {result.skipped.length > 0 && (
            <div>
              <p className="font-semibold text-red-700">{result.skipped.length} rows skipped:</p>
              <ul className="list-disc ml-5">{result.skipped.map((s) => <li key={s.row}>Row {s.row} ({s.who}): {s.why}</li>)}</ul>
            </div>
          )}
          {result.warnings.length > 0 && (
            <div>
              <p className="font-semibold text-amber-700">Check these:</p>
              <ul className="list-disc ml-5">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          {result.created.length > 0 && <Link href="/staff" className="underline">Go to the staff list</Link>}
        </div>
      )}
    </div>
  );
}
