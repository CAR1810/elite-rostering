import { requireManager } from "@/lib/auth";

const IMPORT_HEADERS = ["First name", "Last name", "Email", "Phone", "Roles", "SIA licence number", "SIA licence type", "SIA expiry", "Hourly rate", "Postcode",
  "Date of birth", "Address", "Address since", "NI number", "Passport number", "Passport expiry", "Passport country", "Next of kin name", "Next of kin relationship", "Next of kin phone", "Next of kin address"];

export async function GET() {
  await requireManager();
  const example = ["Sam", "Example", "sam@example.com", "07700 900123", "Door Supervisor", "1234567812345678", "Door Supervisor", "31/03/2028", "13.50", "BN3 1AA",
    "14/02/1990", "1 Example Street Hove", "01/06/2019", "QQ123456C", "123456789", "31/03/2030", "United Kingdom", "Alex Example", "Sibling", "07700 900456", "2 Example Street Hove"];
  const csv = [IMPORT_HEADERS, example].map((r) => r.join(",")).join("\r\n");
  return new Response("\uFEFF" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="staff-import-template.csv"' },
  });
}
