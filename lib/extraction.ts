import { calendar } from "./document-review";
import { z } from "zod";
import { fields, fieldLimit } from "./fields";
import { describe, itemFields } from "./items";

// Adherence and effects can only come from the patient.
export const documentColumns = (kind: string) =>
  itemFields(kind).filter(
    (k) => !["use", "started", "stopped", "effect", "reaction"].includes(k),
  );
const keys = (kind: string) => [...fields[kind], "Date", "OCR", "Uncertainty"];
function strings(names: readonly string[]) {
  return Object.fromEntries(
    names.map((k) => [k, { type: "STRING", nullable: true }]),
  );
}
export const ocrConfig = {
  temperature: 0,
  responseMimeType: "application/json",
  responseSchema: {
    type: "OBJECT",
    properties: { OCR: { type: "STRING" }, Uncertainty: { type: "STRING" } },
    required: ["OCR"],
  },
};
export function documentConfig(kind: string) {
  return {
    temperature: 0,
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        ...strings(keys(kind).filter((k) => k !== "OCR")),
        items: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: strings(documentColumns(kind)),
            required: ["name"],
          },
        },
      },
      required: ["items", kind === "Lab" ? "Results" : "Medicines"],
    },
  };
}
type Row = Record<string, unknown>;
const object = (v: unknown): v is Row =>
  !!v && typeof v === "object" && !Array.isArray(v);
function text(v: unknown, depth = 0): string {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (depth >= 4) return "";
  if (Array.isArray(v))
    return v
      .map((x) => text(x, depth + 1))
      .filter(Boolean)
      .join("\n");
  if (object(v))
    return Object.entries(v)
      .map(([key, x]) => {
        const value = text(x, depth + 1);
        return value ? key + " " + value : "";
      })
      .filter(Boolean)
      .join(" · ");
  return "";
}
export class EmptyDocument extends Error {}
export function parseDocument(kind: string, raw: unknown) {
  const field = kind === "Lab" ? "Results" : "Medicines";
  const source =
    Array.isArray(raw) &&
    raw.length === 1 &&
    object(raw[0]) &&
    keys(kind).some((k) => k in raw[0])
      ? raw[0]
      : raw;
  const doc: Row = Array.isArray(source)
    ? { items: source }
    : object(source)
      ? source
      : {};
  const warnings = new Set<string>();
  const out: Record<string, string> = {};
  for (const key of keys(kind)) {
    const value = text(doc[key]);
    if (value.length > fieldLimit(kind)) {
      warnings.add(key + " exceeds the size limit. Check the original.");
      out[key] = "";
    } else out[key] = value;
    if (
      ["Date", "Follow-up", "Collection date", "Report date"].includes(key) &&
      out[key] &&
      !z.iso.date().safeParse(out[key]).success
    ) {
      out[key] = calendar(out[key]);
      if (!out[key]) warnings.add("Check the " + key + " on the original.");
    }
  }
  const rows =
    Array.isArray(doc.items) && doc.items.length ? doc.items : doc[field];
  if (Array.isArray(rows) && rows.length) {
    const structured: Record<string, string>[] = [];
    const lines: string[] = [];
    for (const row of rows) {
      if (!object(row)) {
        const line = text(row);
        if (line) lines.push(line);
        continue;
      }
      const item = Object.fromEntries(
        documentColumns(kind).map((k) => [k, text(row[k])]),
      );
      if (!item.name)
        item.name = text(
          kind === "Lab" ? row.test : (row.medicine ?? row.brand),
        );
      const line = describe(item, kind);
      if (line) lines.push(line);
      if (
        !item.name?.trim() ||
        Object.values(item).some((s) => s.length > 2000) ||
        (item.collected && !z.iso.date().safeParse(item.collected).success)
      )
        continue;
      structured.push(item);
    }
    const summary = lines.join("\n");
    if (
      structured.length === rows.length &&
      summary.length <= fieldLimit(kind)
    ) {
      out.Items = JSON.stringify(structured);
      if (!out[field]) out[field] = summary;
    } else {
      warnings.add(
        "Some rows need manual review. Check all " +
          field.toLowerCase() +
          " against the original.",
      );
      if (!out[field] && summary.length <= fieldLimit(kind))
        out[field] = summary;
    }
  }
  if (!out.OCR.trim())
    warnings.add(
      "Full transcription unavailable. Verify every field against the original.",
    );
  if (!out.OCR.trim() && !fields[kind].some((k) => out[k].trim()))
    throw new EmptyDocument();
  if (!out[field].trim())
    warnings.add("Check for missing " + field.toLowerCase() + ".");
  out.Uncertainty = [...warnings, out.Uncertainty].filter(Boolean).join(" ");
  return out;
}
