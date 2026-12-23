import { generate } from "./ai";
import { generationBudget } from "./ai-time";
import { Problem } from "./db";
import { reviewDocument } from "./document-review";
import { failures } from "./gemini-status";

export async function processDocument(
  kind: string,
  source: string | { mimeType: string; data: string },
  profile: string,
  groq: boolean,
) {
  const deadline = Date.now() + generationBudget;
  const first =
    typeof source === "string"
      ? { OCR: source }
      : ((await generate(kind, {}, source, false, false, deadline)) as Record<
          string,
          string
        >);
  const ocr = first.OCR;
  // parseDocument adds a row warning to OCR-only results before formatting.
  const readerWarning = first.Uncertainty?.replace(
    /^Check for missing (results|medicines)\.\s*/,
    "",
  );
  if (!ocr?.trim()) return first;
  let best = reviewDocument(kind, first, ocr, profile);
  let stage = "Formatting";
  const problems: string[] = [];
  for (const repair of [false, true]) {
    if (deadline - Date.now() < 1500) {
      problems.push(stage + " time limit reached.");
      break;
    }
    try {
      const parsed = (await generate(
        kind,
        { transcription: ocr, ...(repair ? { issues: best.issues } : {}) },
        undefined,
        false,
        false,
        deadline,
        { ocr, groq, repair },
      )) as Record<string, string>;
      const candidate = reviewDocument(kind, parsed, ocr, profile);
      if (
        !repair ||
        (candidate.count >= best.count &&
          candidate.issues.length <= best.issues.length)
      )
        best = candidate;
      if (!best.issues.length) break;
      stage = "Repair";
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      problems.push(
        stage + " failed. Check the transcription and enter missing details.",
      );
      if (error.message === failures.refused) throw error;
      break;
    }
  }
  const result = best.data;
  result.Uncertainty = [
    ...new Set([...problems, result.Uncertainty, readerWarning]),
  ]
    .filter(Boolean)
    .join(" ");
  result.Review =
    best.count +
    " rows · " +
    (problems.length
      ? "Partial draft"
      : stage === "Repair"
        ? "Repair attempted"
        : "Formatted from transcription");
  return result;
}
