"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Has to be held for a second, so a pocket can't press it. A keyboard or screen reader presses it as normal. */
export default function HoldButton({ onHold, className, children }: { onHold: () => void; className: string; children: ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  return (
    <button type="button" className={`${className} touch-none select-none [-webkit-touch-callout:none] active:opacity-60`}
      onPointerDown={() => { stop(); timer.current = setTimeout(onHold, 1000); }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => { if (e.detail === 0) onHold(); }}>
      {children}
    </button>
  );
}
