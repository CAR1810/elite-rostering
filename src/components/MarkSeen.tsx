"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";

/** Tells the office this shift has been seen, once this spot is actually on the officer's screen. */
export default function MarkSeen({ shiftId }: { shiftId: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      // No signal: it's recorded the next time they open the app
      createClient().rpc("mark_shift_seen", { p_shift: shiftId }).then(({ error }) => { if (error) console.error("mark_shift_seen", error.message); });
    });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, [shiftId]);
  return <span ref={ref} aria-hidden className="block h-px" />;
}
