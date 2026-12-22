// This small independent warning layer supplements clinical review. A non-match
// says nothing about severity and must never be presented as clearance.
export function urgentWarning(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\s+/g, " ");
  if (
    /سانس (نہیں|نہ) آ|دل کا دورہ|اچانک شدید سر درد|چہرے کا ایک حصہ لٹک|گلا بند ہو|سینے میں (شدید )?درد|خودکشی|بے ہوش|خون نہیں رک|سانس لینے میں دشواری/.test(
      normalized,
    )
  )
    return "اگر یہ ابھی ہو رہا ہے یا ابھی ہوا ہے تو فوراً مقامی ایمرجنسی سروس کو کال کریں۔ کسی کو اپنے ساتھ رکھیں۔ خود گاڑی نہ چلائیں اور جواب کا انتظار نہ کریں۔";
  if (
    /\b((?:saans|sans) (?:nahi|nhi|nai) (?:aa|a) (?:rahi|rhi)|(?:seenay|seene|sine) (?:me|mein|mai|main) (?:bohat |shadeed )?dard|khudkushi|cardiac arrest|heart attack|pain in (?:my |the )?chest|chest hurts|severe chest discomfort|throat (?:is )?swelling|tongue (?:is )?swelling|unable to speak|cant speak|passed out|cannot move one side|seizure right now|want to die|thinking (?:about|of) suicide|not breathing|gasping for air|unable to breathe|cannot catch my breath|lips turning blue|coughing up blood|vomiting blood|cant move one side|trouble speaking|throat (?:is )?closing|cant breathe|cannot breathe|struggling to breathe|difficulty breathing|trouble breathing|shortness of breath|chest (pain|pressure|tightness)|face droop(?:ing)?|slurred speech|sudden (?:weakness|numbness)|one[- ]sided weakness|worst headache|thunderclap headache|sudden severe headache|unconscious|unresponsive|severe bleeding|overdos(?:e|ed)|kill myself|end my life|suicidal|saans nahi aa rahi|seene mein dard)\b/.test(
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
  for (const concept of conceptsFor(text)) words.add(concept);
  return words;
}

// Concept tags aid retrieval only. They are never supplied as medical facts.
const concepts: Record<string, RegExp> = {
  headache:
    /headache|head pain|sar (?:mein |ka )?dard|sir dard|سر میں درد|سر درد/i,
  throat:
    /sore throat|throat pain|pharyngitis|gal[ae] (?:mein )?dard|گلے میں درد/i,
  paracetamol: /panadol|paracetamol|acetaminophen|پیناڈول|پیراسیٹامول/i,
  fever: /fever|bukhar|bukhaar|بخار/i,
  glucose: /diabet(?:es|ic)?|sugar|blood sugar|glucose|hba1c|شوگر/i,
  pressure: /hypertension|blood pressure|بلڈ پریشر|\bbp\b/i,
  reaction: /allerg|reaction|side effect|adverse/i,
  respiratory: /breath|asthma|wheez|saans|سانس|دمہ/i,
  gastric: /gastric|stomach|abdominal|pait (?:mein )?dard/i,
  dizziness: /dizz|vertigo|lightheaded|chakkar|چکر/i,
  medication: /medicin|medication|tablet|dose|dawai|prescri/i,
  sleep: /sleep|insomnia|neend|نیند/i,
};
const stop = new Set(
  "what where when why did does had have has how about any can could should with and the this that from was were are you your for now again earlier before previous records record remember tell last time after today more like other some been having please".split(
    " ",
  ),
);
export function conceptsFor(text: string) {
  return Object.keys(concepts).filter((k) => concepts[k].test(text));
}
export function relevantMessages(
  question: string,
  items: { date: Date; message: string }[],
) {
  const tokens = (s: string) =>
    new Set(
      [...terms(s)].filter(
        (w) => w.length >= 3 && !stop.has(w) && !/^[0-9]+$/.test(w),
      ),
    );
  const query = tokens(question);
  const rows = items.map((item) => ({
    ...item,
    words: tokens(item.message),
  }));
  const weights = new Map(
    [...query].map((w) => [
      w,
      1 +
        Math.log(
          (1 + rows.length) / (1 + rows.filter((r) => r.words.has(w)).length),
        ),
    ]),
  );
  const ranked = rows
    .map((r) => ({
      ...r,
      score:
        [...query].reduce(
          (score, w) =>
            score +
            (r.words.has(w)
              ? weights.get(w)! * (Object.hasOwn(concepts, w) ? 2 : 1)
              : 0),
          0,
        ) / Math.sqrt(1 + r.words.size),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  return ranked
    .filter((r) => {
      const key = r.message.toLowerCase().trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8)
    .map(({ date, message }) => ({ date, message }));
}

// Require the remaining terms too, so a qualifier such as a date isn't lost.
export function matchesHistory(text: string, query: string) {
  const q = query.trim().toLowerCase();
  if (text.toLowerCase().includes(q)) return true;
  const tags = conceptsFor(q);
  if (!tags.length) return false;
  let rest = q;
  for (const tag of tags) {
    if (!concepts[tag].test(text)) return false;
    rest = rest.replace(concepts[tag], "");
  }
  const tokens = terms(text);
  return [...terms(rest)].every((w) => tokens.has(w));
}

// Extractive rolling context. Keep quotes intact and in chronological order.
export function earlierQuestions(question: string, older: string[]) {
  const relevant = relevantMessages(
    question,
    older.map((message, i) => ({ message, date: new Date(i) })),
  );
  const chosen = new Set<number>();
  let budget = 3200;
  for (const i of [
    0,
    ...relevant.map((r) => +r.date),
    older.length - 1,
    older.length - 2,
  ]) {
    const s = older[i];
    if (!s || chosen.has(i) || s.length > budget) continue;
    chosen.add(i);
    budget -= s.length;
    if (chosen.size === 5) break;
  }
  return [...chosen].sort((a, b) => a - b).map((i) => older[i]);
}
