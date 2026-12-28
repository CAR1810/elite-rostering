export const INCIDENT_KINDS = [
  "Theft or shoplifting", "Assault or violence", "Threatening or abusive behaviour", "Injury or medical",
  "Fire or alarm", "Damage or vandalism", "Trespass or break-in", "Lost or found property", "Safety hazard", "Other",
];
export const SERVICES = ["Police", "Ambulance", "Fire"];
export const INCIDENT_SELECT = "*, shifts(id, starts_at, ends_at, sites(name, clients(name)))";
