"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import ImageUpload from "./ImageUpload";

/** Upload straight into the vetting file (ID, proof of address, right to work). */
export default function DocumentUpload({ profileId, kind, label }: { profileId: string; kind: "id" | "address" | "rtw"; label: string }) {
  const router = useRouter();
  return (
    <ImageUpload
      profileId={profileId}
      kind={`doc-${kind}`}
      name={`doc_${kind}`}
      label={label}
      onUploaded={async (path) => {
        await createClient().rpc("add_my_document", { kind, path });
        router.refresh();
      }}
    />
  );
}
