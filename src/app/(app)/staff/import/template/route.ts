import { requireManager } from "@/lib/auth";

const IMPORT_HEADERS = ["First name", "Last name", "Email", "Phone", "Roles", "SIA licence number", "SIA licence type", "SIA expiry", "Hourly rate", "Postcode"];

export async function GET() {
  await requireManager();
  const example = ["Sam", "Example", "sam@example.com", "07700 900123", "Door Supervisor", "1234567812345678", "Door Supervisor", "31/03/2028", "13.50", "BN3 1AA"];
  const csv = [IMPORT_HEADERS, example].map((r) => r.join(",")).join("\r\n");
  return new Response("\uFEFF" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="staff-import-template.csv"' },
  });
}
