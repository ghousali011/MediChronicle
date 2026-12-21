import { terms, conceptsFor } from "./companion";
type RecordItem = {
  id: string;
  kind: string;
  date: string;
  data: Record<string, string>;
};
export const reminderTypes = [
  "Symptom check-in",
  "Appointment",
  "Medication",
  "Lab test",
  "Personal",
] as const;
export const dayKey = (date = new Date()) => date.toISOString().slice(0, 10);
export function nextDay(day: string) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return dayKey(d);
}
const topicNames: Record<string, string> = {
  headache: "Headaches",
  throat: "Throat symptoms",
  fever: "Fever",
  sleep: "Sleep",
  dizziness: "Dizziness",
  gastric: "Stomach symptoms",
  respiratory: "Breathing",
  reaction: "Reactions",
  pressure: "Blood pressure",
  glucose: "Blood sugar",
};
function context(e: RecordItem) {
  const d = e.data;
  return [
    d.Symptom,
    d.Symptoms,
    d.Reason,
    d.Condition,
    d.Diagnosis,
    d["Documented diagnosis"],
    d.Reaction,
    e.kind === "Memory" && d.Notes,
  ]
    .filter(Boolean)
    .join(" ");
}
export function patterns<T extends RecordItem>(records: T[]) {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    for (const topic of conceptsFor(context(record))) {
      if (!topicNames[topic]) continue;
      const group = groups.get(topic) ?? [];
      group.push(record);
      groups.set(topic, group);
    }
  }
  return [...groups]
    .map(([topic, items]) => ({
      label: topicNames[topic],
      items,
      days: new Set(items.map((e) => e.date.slice(0, 10))).size,
    }))
    .filter((g) => g.days >= 2)
    .sort((a, b) => b.days - a.days);
}
export function doctorsFor<T extends RecordItem>(records: T[], query: string) {
  const wanted = terms(query);
  const tags = conceptsFor(query);
  for (const [tag, label] of Object.entries(topicNames))
    if (label === query) tags.push(tag);
  for (const tag of tags) wanted.add(tag);
  const specialties: Record<string, RegExp> = {
    throat: /\bent\b|otolaryng/i,
    headache: /neurolog/i,
    glucose: /endocrin/i,
    gastric: /gastroenter/i,
    respiratory: /pulmon/i,
    reaction: /allerg/i,
    pressure: /cardiolog/i,
  };
  const map = new Map<
    string,
    {
      name: string;
      specialty: string;
      place: string;
      matches: T[];
      score: number;
      reason: string;
    }
  >();
  for (const e of records) {
    const d = e.data,
      name = d.Doctor?.trim();
    if (!name) continue;
    const place = d.Clinic || d.Hospital || "",
      specialty = d.Specialty || "";
    const key = JSON.stringify([name, place, specialty]).toLowerCase();
    const text = context(e),
      tokens = terms(text);
    const direct =
      [...wanted].some(
        (t) =>
          t.length >= 3 &&
          tokens.has(t) &&
          ![
            "and",
            "the",
            "doctor",
            "for",
            "have",
            "with",
            "from",
            "this",
            "pain",
            "what",
          ].includes(t),
      ) ||
      (!!query.trim() &&
        text.toLowerCase().includes(query.trim().toLowerCase()));
    const spec = tags.some((t) => specialties[t]?.test(specialty));
    const literal = [name, place, specialty].some((t) =>
      t.toLowerCase().includes(query.trim().toLowerCase()),
    );
    const score = direct ? 3 : spec ? 2 : literal ? 1 : 0;
    if (!score) continue;
    const group = map.get(key) ?? {
      name,
      specialty,
      place,
      matches: [] as T[],
      score: 0,
      reason: "",
    };
    if (score > group.score) {
      group.reason = direct
        ? "Related history"
        : spec
          ? "Related specialty"
          : "Previous record";
      group.score = score;
    }
    group.matches.push(e);
    map.set(key, group);
  }
  return [...map.values()].sort(
    (a, b) =>
      b.score - a.score ||
      b.matches.length - a.matches.length ||
      b.matches[0].date.localeCompare(a.matches[0].date),
  );
}
