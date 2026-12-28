import UniformPicker from "@/components/UniformPicker";
import { JOB_TYPES } from "@/lib/jobType";
import { CHECK_CALL_OPTIONS } from "@/lib/checkCalls";
// Shared form fields for adding and editing a site.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function SiteFields({ site, positions }: { site?: any; positions: { id: string; name: string }[] }) {
  return (
    <>
      <div className="grid sm:grid-cols-3 gap-3">
        <div><label className="label">Site name</label><input name="name" required defaultValue={site?.name ?? ""} className="input" placeholder="Co-op, Arthur Rd, Windsor" /></div>
        <div className="sm:col-span-2"><label className="label">Address</label><input name="address" required defaultValue={site?.address ?? ""} className="input" /></div>
        <div><label className="label">Postcode</label><input name="postcode" required defaultValue={site?.postcode ?? ""} className="input" /></div>
        <div><label className="label">Clock-in radius (metres)</label><input name="clock_radius_m" type="number" defaultValue={site?.clock_radius_m ?? 200} className="input" /></div>
        <div>
          <label className="label">Usual role</label>
          <select name="default_position_id" defaultValue={site?.default_position_id ?? ""} className="input">
            <option value="">—</option>
            {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="job_type">Usual job type</label>
          <select id="job_type" name="job_type" defaultValue={site?.job_type ?? ""} className="input">
            <option value="">—</option>
            {JOB_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="check_call_mins">Check calls</label>
          <select id="check_call_mins" name="check_call_mins" defaultValue={site?.check_call_mins ?? ""} className="input">
            <option value="">Off</option>
            {CHECK_CALL_OPTIONS.map(([mins, label]) => <option key={mins} value={mins}>{label}</option>)}
          </select>
        </div>
      </div>
      <div><label className="label">Usual uniform at this site</label><UniformPicker value={site?.uniform} /></div>
      <div><label className="label">Site instructions for officers</label><textarea name="instructions" defaultValue={site?.instructions ?? ""} className="input" rows={2} /></div>
    </>
  );
}
