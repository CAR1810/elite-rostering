"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Red bar on every manager page while a panic alert is open. Checks every 5 seconds. */
export default function PanicBanner() {
  const [open, setOpen] = useState<{ acknowledged_at: string | null; safe_at: string | null }[]>([]);
  useEffect(() => {
    const supabase = createClient();
    const check = async () => {
      const { data } = await supabase.from("panic_alerts").select("acknowledged_at, safe_at").is("closed_at", null);
      if (data) setOpen(data); // on an error keep showing what we had
    };
    check();
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
  }, []);
  if (!open.length) return null;
  const waiting = open.filter((a) => !a.acknowledged_at && !a.safe_at).length;
  return (
    <div role="alert"><Link href="/panic" className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-red-600 p-4 font-semibold text-white hover:bg-red-700">
      {waiting ? `PANIC ALERT: ${waiting} not answered` : `${open.length} panic ${open.length === 1 ? "alert" : "alerts"} still open`} <span aria-hidden>›</span>
    </Link></div>
  );
}
