// This small independent warning layer supplements clinical review. A non-match
// says nothing about severity and must never be presented as clearance.
export function urgentWarning(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\s+/g, " ");
  if (
    /\b(cant breathe|cannot breathe|struggling to breathe|difficulty breathing|trouble breathing|shortness of breath|chest (pain|pressure|tightness)|face droop(?:ing)?|slurred speech|sudden (?:weakness|numbness)|one[- ]sided weakness|worst headache|thunderclap headache|sudden severe headache|unconscious|unresponsive|severe bleeding|overdos(?:e|ed)|kill myself|end my life|suicidal|saans nahi aa rahi|seene mein dard)\b/.test(
      normalized,
    )
  )
    return "If this is happening now or just happened, call local emergency services immediately. Ask someone nearby to stay with you. Do not drive yourself or wait for a chat reply. If you meant a past record, please clarify the date and what you want to review.";
  return "";
}
export function localResponse(text: string) {
  const warning = urgentWarning(text);
  if (warning) return warning;
  if (/^(hi|hey|hello|salam|assalam o alaikum)[.!? ]*$/i.test(text))
    return "Hello! How are you feeling today? I can help review your history or talk through a new symptom.";
  if (/^(thanks|thank you|nice|great|ok|okay)( bro)?[.! ]*$/i.test(text))
    return "You’re welcome! What else would you like to go over?";
  if (/^\?+$/.test(text))
    return "Which part would you like me to explain in more detail?";
  return "";
}
export function memoryDraft(question: string) {
  const severity = question.match(/\b(10|[0-9])\s*\/\s*10\b/)?.[1];
  const duration = question.match(
    /\b\d+\s*(?:minutes?|hours?|days?|weeks?|months?)\b/i,
  )?.[0];
  return {
    Notes: question,
    Severity: severity || "",
    Duration: duration || "",
    Category: /\b(medicine|dose|took|tablet|side effect|medication)\b/i.test(
      question,
    )
      ? "Medication experience"
      : /\b(ache|headache|pain|fever|cough|sore|dard|symptom)\b/i.test(question)
        ? "Symptom"
        : "Personal note",
  };
}
export function terms(text: string) {
  const words = new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  for (const [pattern, tag] of [
    [/headache|head pain|sar (?:mein |ka )?dard|سر درد/i, "headache"],
    [/sore throat|throat pain|pharyngitis|gal[ae] (?:mein )?dard/i, "throat"],
    [/panadol|paracetamol|acetaminophen/i, "paracetamol"],
    [/fever|bukhar|بخار/i, "fever"],
  ] as const)
    if (pattern.test(text)) words.add(tag);
  return words;
}
