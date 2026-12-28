"use client";

import { useState } from "react";
import ImageUpload from "./ImageUpload";

type Props = {
  profileId: string; action: (form: FormData) => Promise<void>; today: string;
  shareCode: string; checkedCode: string; documentType: string; checkedOn: string; expiresOn: string;
};

/** Records a right to work check. A new share code needs the Home Office document and an expiry date or "no time limit". */
export default function RightToWorkForm({ profileId, action, today, shareCode, checkedCode, documentType, checkedOn, expiresOn }: Props) {
  const [code, setCode] = useState(shareCode);
  const typed = code.replace(/\s/g, "").toUpperCase();
  const isNew = typed !== "" && typed !== checkedCode;
  const [noLimit, setNoLimit] = useState(Boolean(checkedOn) && !expiresOn && shareCode === checkedCode);

  return (
    <form action={action} className="space-y-3 border-t pt-3">
      <input type="hidden" name="original_code" value={shareCode} />
      <div className="grid sm:grid-cols-3 gap-3 items-start">
        <div>
          <label className="label" htmlFor="rtw_share_code">Share code</label>
          <input id="rtw_share_code" name="rtw_share_code" value={code} onChange={(e) => setCode(e.target.value)} className="input uppercase" />
        </div>
        <div>
          <label className="label" htmlFor="rtw_document_type">Document seen, if no share code</label>
          <input id="rtw_document_type" name="rtw_document_type" defaultValue={documentType} placeholder="e.g. British passport" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="rtw_checked_on">Checked on</label>
          <input id="rtw_checked_on" name="rtw_checked_on" type="date" required max={today} defaultValue={isNew || !checkedOn ? today : checkedOn} className="input" />
        </div>
        <ImageUpload profileId={profileId} kind="rtw-check" name="check_path" required={isNew}
          label={isNew ? "Document downloaded from the Home Office (PDF or photo)" : "Add another document (PDF or photo)"} />
        <div className="space-y-2">
          <label className="label" htmlFor="rtw_expires_on">Right to work expires on</label>
          <input id="rtw_expires_on" name="rtw_expires_on" type="date" required={!noLimit} disabled={noLimit} defaultValue={isNew ? "" : expiresOn} className="input" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="no_limit" checked={noLimit} onChange={(e) => setNoLimit(e.target.checked)} /> No time limit
          </label>
        </div>
      </div>
      <button className="btn">Save right to work check</button>
    </form>
  );
}
