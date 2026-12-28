export const JOB_TYPES = ["Retail", "Pub or club", "Event", "Festival", "Static site", "Patrol", "Cleaning", "Other"];

/** The job type picked on a form, or null if it's blank or not one of ours. */
export function jobTypeFromForm(form: FormData) {
  const v = (form.get("job_type") ?? "").toString();
  return JOB_TYPES.includes(v) ? v : null;
}
