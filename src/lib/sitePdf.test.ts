// Run with: npx tsx --test src/lib/sitePdf.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { sitePdf } from "@/lib/sitePdf";
import { summariseSite } from "@/lib/siteReport";

test("makes a PDF file, even for a site with nothing to report", async () => {
  const pdf = await sitePdf({ site: "Żabka", client: "", ...summariseSite([], [], 0) }, "2026-12-01", "2026-12-31", []);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});
