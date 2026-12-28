import { createClient } from "@/lib/supabase/server";
import { fmtDay, fmtTime } from "@/lib/time";

/** What the officer reported, with the photos. Used by the officer's own list and the managers' page. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function IncidentDetails({ i }: { i: any }) {
  const supabase = await createClient();
  const files = i.photo_paths.length ? (await supabase.storage.from("staff-documents").createSignedUrls(i.photo_paths, 3600)).data ?? [] : [];
  const rows: [string, string | null][] = [
    ["Happened", `${fmtDay(i.occurred_at)} at ${fmtTime(i.occurred_at)}`],
    ["Where on site", i.location],
    ["What happened", i.description],
    ["People involved and witnesses", i.people],
    ["What was done", i.action_taken],
    ["Emergency services", [i.services.join(", "), i.services_ref && `Reference: ${i.services_ref}`].filter(Boolean).join(". ") || "None called"],
  ];
  return (
    <div className="space-y-3 text-sm">
      <dl className="space-y-3">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt className="text-slate-500">{k}</dt><dd className="whitespace-pre-wrap break-words">{v}</dd></div>
        ))}
      </dl>
      {files.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {files.map((f, n) => f.signedUrl && (
            <a key={f.path} href={f.signedUrl} target="_blank" rel="noopener noreferrer" className="underline">
              {f.path?.endsWith(".pdf") ? `Open document ${n + 1}`
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={f.signedUrl} alt={`Photo ${n + 1}`} className="h-32 rounded-lg border object-cover" />}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
