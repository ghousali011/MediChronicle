export const medicineFields = [
  "name",
  "generic",
  "strength",
  "dose",
  "frequency",
  "duration",
  "route",
  "instructions",
  "use",
  "started",
  "stopped",
  "effect",
  "reaction",
] as const;
export const labFields = [
  "name",
  "value",
  "unit",
  "range",
  "flag",
  "specimen",
  "collected",
] as const;
export const usage = [
  "Assumed taken (unconfirmed)",
  "Currently taking",
  "Confirmed taken",
  "Completed",
  "Partly taken",
  "Stopped",
  "Not taken",
  "Unknown",
] as const;
export const supportsItems = (kind: string) =>
  kind === "Prescription" || kind === "Lab";
export const linkable = (kind: string) =>
  [
    "Prescription",
    "Lab",
    "Document",
    "Procedure",
    "Taken",
    "Prescribed",
    "Symptom",
    "Diagnosis",
    "Allergy",
  ].includes(kind);
export const itemFields = (kind: string) =>
  kind === "Lab" ? labFields : medicineFields;
export function describe(row: Record<string, string>, kind: string) {
  return itemFields(kind)
    .filter((k) => row[k])
    .map((k) => (k === "name" ? row[k] : k + " " + row[k]))
    .join(" · ");
}
