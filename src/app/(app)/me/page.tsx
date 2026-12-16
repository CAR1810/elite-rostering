import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function MyDetails() {
  const me = await getMe();
  const supabase = await createClient();
  const { data: sia } = await supabase.from("sia_licences").select("licence_number, licence_type, expires_on").eq("profile_id", me.id).order("expires_on", { ascending: false });
  const latest = sia?.[0];
  const days = latest ? Math.round((Date.parse(latest.expires_on) - Date.now()) / 864e5) : null;

  return (
    <div className="space-y-4 max-w-lg">
      <h1 className="text-2xl font-semibold">Hello, {me.first_name}</h1>
      <section className="card space-y-1">
        <h2 className="font-semibold">My SIA licence</h2>
        {latest ? (
          <>
            <p className="text-sm">{latest.licence_type} · {latest.licence_number.replace(/(\d{4})(?=\d)/g, "$1 ")}</p>
            <p className={`text-sm ${days !== null && days <= 90 ? "text-amber-700 font-medium" : ""}`}>
              Expires {new Date(latest.expires_on).toLocaleDateString("en-GB")}
              {days !== null && days <= 90 && ` (${days} days). Please renew and send the new badge to the office.`}
            </p>
          </>
        ) : (
          <p className="text-sm text-slate-600">No licence on file. Please send your SIA badge to the office.</p>
        )}
      </section>
      <section className="card">
        <h2 className="font-semibold">Shifts</h2>
        <p className="text-sm text-slate-600">Available and upcoming shifts will appear here in the next update.</p>
      </section>
    </div>
  );
}
