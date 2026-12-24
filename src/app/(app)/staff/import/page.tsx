import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ImportForm from "./ImportForm";

export default async function ImportStaffPage() {
  await requireManager();
  const supabase = await createClient();
  const { data: positions } = await supabase.from("positions").select("name").order("name");
  return (
    <div className="space-y-4 max-w-2xl">
      <Link href="/staff" className="block w-fit text-sm underline">← Staff</Link>
      <h1 className="text-2xl font-semibold">Import staff from a spreadsheet</h1>
      <div className="card text-sm space-y-2">
        <p>Upload an Excel (.xlsx) or CSV file with one person per row. <a href="/staff/import/template" download className="underline">Download the template</a>.</p>
        <p>Columns: First name, Last name, Email, Phone, Roles, SIA licence number, SIA licence type, SIA expiry, Hourly rate, Postcode, Date of birth, Address, Address since (the date they moved in), NI number, Passport number, Passport expiry, Passport country, Next of kin name, relationship, phone and address. Only names and email are required.</p>
        <p>Roles must match: {(positions ?? []).map((p) => p.name).join(", ")}. Separate several with a comma.</p>
        <p className="text-slate-600">Everyone is added as an officer. Anyone whose email is already on the system is skipped. Each person then adds the rest of their details themselves under My profile.</p>
      </div>
      <ImportForm />
    </div>
  );
}
