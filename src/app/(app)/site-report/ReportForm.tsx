"use client";

import { useEffect, useState } from "react";

function save(file: File, url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
}

/** Makes the PDF without leaving the page, so the incident wording isn't lost. Computers save it straight away; phones choose to share or save it. */
export default function ReportForm({ fileName, children }: { fileName: string; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [made, setMade] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => () => { if (made) URL.revokeObjectURL(made.url); }, [made]);
  const canShare = made && navigator.canShare?.({ files: [made.file] });

  async function make(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = new FormData(e.currentTarget);
    setBusy(true); setProblem(""); setMade(null);
    try {
      const res = await fetch("/site-report/pdf", { method: "POST", body });
      if (res.headers.get("Content-Type") !== "application/pdf") {
        // A redirect means the sign-in has run out
        throw new Error(res.redirected ? "You've been signed out. Sign in again in another tab, then press Make PDF." : res.status < 500 ? await res.text() : "");
      }
      const file = new File([await res.blob()], fileName, { type: "application/pdf" });
      const url = URL.createObjectURL(file);
      setMade({ file, url });
      if (!matchMedia("(pointer: coarse)").matches) save(file, url);
    } catch (err) {
      setProblem((err instanceof Error && !(err instanceof TypeError) && err.message) || "The PDF couldn't be made. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    // Anything changed after the PDF was made isn't in it, so it has to be made again
    <form onSubmit={make} onInput={() => setMade(null)} className="space-y-4">
      {children}
      <button className="btn" disabled={busy}>{busy ? "Making the PDF…" : "Make PDF"}</button>
      <div aria-live="polite">
        {problem && <p className="text-sm text-red-600">{problem}</p>}
        {made && (
          <div className="card space-y-3 text-sm">
            <p><b>Your PDF is ready.</b> Read it through, then attach it to an email{canShare ? " or share it from here" : ""}.</p>
            <div className="flex flex-wrap gap-2">
              {canShare && <button type="button" className="btn" onClick={() => navigator.share({ files: [made.file] }).catch(() => {})}>Email or share</button>}
              <button type="button" className="btn-secondary" onClick={() => save(made.file, made.url)}>Save PDF</button>
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
