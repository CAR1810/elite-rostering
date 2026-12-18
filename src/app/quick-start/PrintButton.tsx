"use client";

export default function PrintButton() {
  return <button onClick={() => window.print()} className="btn">Print or save as PDF</button>;
}
