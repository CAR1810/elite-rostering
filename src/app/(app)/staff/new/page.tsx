import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createStaff } from "../actions";

export default async function NewStaffPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireManager();
  const q = await searchParams;
  return (
    <form action={createStaff} className="card space-y-4 max-w-xl">
      <h1 className="text-xl font-semibold">Add staff member</h1>
      {q.error && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          {q.error}{q.existing && <> <Link className="underline" href={`/staff/${q.existing}`}>Open their record</Link>.</>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">First name</label><input name="first_name" required defaultValue={q.first_name ?? ""} className="input" /></div>
        <div><label className="label">Last name</label><input name="last_name" required defaultValue={q.last_name ?? ""} className="input" /></div>
        <div><label className="label">Email (used to sign in)</label><input name="email" type="email" required className="input" /></div>
        <div><label className="label">Phone</label><input name="phone" defaultValue={q.phone ?? ""} className="input" /></div>
        <div><label className="label">Date of birth</label><input name="date_of_birth" type="date" className="input" /></div>
        <div><label className="label">Home postcode</label><input name="postcode" className="input" /></div>
        <div><label className="label">Hourly rate (£)</label><input name="default_hourly_rate" type="number" step="0.01" className="input" /></div>
        <div>
          <label className="label">Access</label>
          <select name="role" className="input" defaultValue="officer">
            <option value="officer">Officer</option><option value="manager">Manager</option><option value="admin">Admin</option>
          </select>
        </div>
      </div>
      <button className="btn">Create and open vetting file</button>
    </form>
  );
}
