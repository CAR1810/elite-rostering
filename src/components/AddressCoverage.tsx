import { findGaps, type Address } from "@/lib/vetting";

const uk = (d: Date) => d.toLocaleDateString("en-GB");

/** Says whether the addresses cover the full 5 years and, if not, which dates are missing. */
export default function AddressCoverage({ addresses }: { addresses: Address[] }) {
  const gaps = findGaps(addresses);
  if (!gaps.length) return <p className="text-sm text-green-700">✓ All 5 years covered.</p>;
  return (
    <p className="text-sm text-amber-700">
      Still need an address for: {gaps.map((g) => `${uk(g.from)} to ${uk(g.to)}`).join("; ")}
    </p>
  );
}
