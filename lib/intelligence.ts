import type { Entry, LabObservation } from "@prisma/client";

export function intent(question: string) {
  const exact = question
    .trim()
    .toLowerCase()
    .match(
      /^(?:(?:please )?(?:show|summarize|read|what was|when was)(?: me)? )?(?:my |the )?(?:most recent|latest|last) (lab report|visit|prescription)[?.!]*$/,
    );
  if (exact)
    return {
      intent: "latest by record date",
      kind:
        exact[1] === "lab report"
          ? "Lab"
          : exact[1] === "visit"
            ? "Visit"
            : "Prescription",
    };
  if (
    /\b(trend|compare|change|over time|improved|worse)\b|موازنہ/i.test(question)
  )
    return { intent: "compare dated evidence" };
  if (/\b(how many|ever|all|history|kabhi)\b|کبھی/i.test(question))
    return { intent: "review full history" };
  return { intent: "contextual question" };
}

export function labDifferences(
  records: (Entry & { observations?: LabObservation[] })[],
  selected: Set<number>,
) {
  const seen = new Map<string, { value: string; source: number }>();
  const flags = new Set<string>();
  for (const [i, e] of records.entries()) {
    if (e.kind !== "Lab" || !selected.has(i + 1)) continue;
    for (const row of e.observations ?? []) {
      const { name, unit, specimen, collected, value } = row;
      if (!name || !unit || !specimen || !collected || !value) continue;
      const key = JSON.stringify([
        collected.slice(0, 10),
        name.trim().toLowerCase(),
        unit.trim(),
        specimen.trim().toLowerCase(),
      ]);
      const previous = seen.get(key);
      if (!previous) seen.set(key, { value, source: i + 1 });
      else if (
        previous.value !== value &&
        !(
          Number.isFinite(Number(value)) &&
          Number(value) === Number(previous.value)
        )
      ) {
        flags.add(
          name +
            " on " +
            collected.slice(0, 10) +
            " has different values in " +
            (previous.source === i + 1
              ? "[" + previous.source + "]"
              : "[" + previous.source + "] and [" + (i + 1) + "]") +
            ". Check collection times and originals.",
        );
        if (flags.size >= 5) return [...flags];
      }
    }
  }
  return [...flags];
}
