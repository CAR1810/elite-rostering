"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Resize a photo in the browser so uploads stay small (max 1600px, JPEG). */
async function compress(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", 0.82));
}

/**
 * Uploads a photo or PDF to the staff-documents bucket under <profileId>/ and puts the
 * stored path in a hidden input called `name`, so a normal form can save it.
 */
export default function ImageUpload({
  profileId, kind, name, label, selfie = false, required = false, onUploaded,
}: {
  profileId: string; kind: string; name: string; label: string; selfie?: boolean; required?: boolean;
  onUploaded?: (path: string) => void;
}) {
  const [path, setPath] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">("idle");

  async function handle(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const input = e.target;
    input.setCustomValidity("Wait for the upload to finish."); // so the form can't be sent without it
    setStatus("uploading");
    try {
      const isPdf = file.type === "application/pdf";
      const body = isPdf ? file : await compress(file);
      const key = `${profileId}/${kind}-${Date.now()}.${isPdf ? "pdf" : "jpg"}`;
      const supabase = createClient();
      const { error } = await supabase.storage.from("staff-documents").upload(key, body, {
        contentType: isPdf ? "application/pdf" : "image/jpeg",
      });
      if (error) throw error;
      setPath(key);
      setPreview(isPdf ? null : URL.createObjectURL(body));
      setStatus("done");
      onUploaded?.(key);
    } catch {
      input.value = "";
      setStatus("error");
    } finally {
      input.setCustomValidity("");
    }
  }

  return (
    <div>
      <label className="label">{label}</label>
      <input
        type="file"
        accept={selfie ? "image/*" : "image/*,application/pdf"}
        {...(selfie ? { capture: "user" as const } : {})}
        onChange={handle}
        required={required && !path}
        className="text-sm"
      />
      <input type="hidden" name={name} value={path} />
      {status === "uploading" && <p className="text-xs text-slate-500">Uploading...</p>}
      {status === "error" && <p className="text-xs text-red-600">Upload failed. Try again.</p>}
      {status === "done" && <p className="text-xs text-green-700">Uploaded.</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {preview && <img src={preview} alt="" className="mt-2 h-24 rounded border object-cover" />}
    </div>
  );
}
