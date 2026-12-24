import Link from "next/link";
import { requireManager } from "@/lib/auth";
import CompareForm from "./CompareForm";

export default async function ComparePage() {
  await requireManager();
  return (
    <div className="space-y-4">
      <Link href="/timesheets" className="block w-fit text-sm underline">← Timesheets</Link>
      <h1 className="text-2xl font-semibold">Pilot check: compare with Ubeya</h1>
      <p className="text-sm text-slate-600 max-w-2xl">
        Upload Ubeya&apos;s &quot;Detailed payroll report&quot; for a pay period. Each shift is matched to ours by the person&apos;s name and the date,
        and the hours are compared. Nothing is saved, and the file isn&apos;t kept.
      </p>
      <CompareForm />
    </div>
  );
}
