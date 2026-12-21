import { z } from "zod";
import { memoryDraft } from "./companion";

const span = z.string().trim().min(1).max(240);
export const proposal = z.object({
  quote: z.string().trim().min(3).max(1500),
  category: z.enum([
    "Symptom",
    "Medication experience",
    "Lifestyle",
    "Preference",
    "Personal note",
  ]),
  medicine: span.optional(),
  effect: span.optional(),
  reaction: span.optional(),
});
export const memorySchema = {
  type: "OBJECT",
  properties: {
    quote: { type: "STRING" },
    category: { type: "STRING" },
    medicine: { type: "STRING" },
    effect: { type: "STRING" },
    reaction: { type: "STRING" },
  },
  required: ["quote", "category"],
};
export const memoryInstruction = `Optionally add "memory" to the answer JSON ONLY when the latest patient question itself explicitly reports a personal health event, lifestyle fact or preference. Never extract a question, speculation, negation, prior record, another person's experience or your own words. Use one exact continuous quote from the current message preserving qualifiers and context. Return {quote, category} with category Symptom, Medication experience, Lifestyle, Preference or Personal note. Optional medicine, effect and reaction must each be exact substrings of the quote. Never infer drug use, benefit or causality. Omit memory when uncertain.`;

export function suggestion(message: string, raw: unknown) {
  const parsed = proposal.safeParse(raw);
  const source = parsed.success ? parsed.data : undefined;
  // Use the full original, even when the proposed quotation omits important qualifiers.
  if (
    /[?؟]|\b(?:if|hypothetically|denies|never|not|no|didn't|don't|should|could|would)\b/i.test(
      message,
    )
  )
    return;
  const draft = memoryDraft(message);
  if (source && message.includes(source.quote)) {
    const exact = (v?: string) => (v && source.quote.includes(v) ? v : "");
    return {
      ...draft,
      Category: source.category,
      Medicine: exact(source.medicine),
      Effect: exact(source.effect),
      Reaction: exact(source.reaction),
    };
  }
  if (
    draft.Category !== "Personal note" &&
    (/\b(i|my|me|mujhe|mera)\b/i.test(message) ||
      draft.Severity ||
      draft.Duration)
  )
    return draft;
}
