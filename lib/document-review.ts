type Fields = Record<string, string>;
const clean = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const identity = (s: string) =>
  clean(s).replace(/^(?:mr|mrs|ms|miss|dr)\.?\s+/, "");
export function calendar(s: string) {
  const m = s.trim().match(/^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})$/);
  if (!m) return "";
  let [a, b, c] = m.slice(1).map(Number);
  if (m[1].length !== 4) {
    if (m[3].length !== 4 || (a <= 12 && b <= 12 && a !== b)) return "";
    [a, b, c] = a > 12 ? [c, b, a] : [c, a, b];
  }
  const date = new Date(Date.UTC(a, b - 1, c));
  return date.getUTCFullYear() === a &&
    date.getUTCMonth() === b - 1 &&
    date.getUTCDate() === c
    ? date.toISOString().slice(0, 10)
    : "";
}
// Only interpret lines under a printed test/value/unit/reference header.
// Explanatory notes and illustrative ranges aren't patient observations.
export function table(text: string) {
  const rows: Fields[] = [];
  let reading = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*test.*\b(?:value|result).*unit.*(?:reference|range)/i.test(line)) {
      reading = true;
      continue;
    }
    if (
      /^\s*(?:clinical notes|notes|comments|interpretation|possible causes|disclaimer|page \d)/i.test(
        line,
      )
    )
      reading = false;
    if (!reading) continue;
    const m = line
      .trim()
      .match(
        /^(.+?)\s+(?:([HL])\s+)?([<>]?\s*[\d,.]+)\s+([^\s]+)\s+((?:[<>]=?\s*[\d,.]+|[\d,.]+\s*[-–]\s*[\d,.]+))(?:\s+([HL]))?$/,
      );
    if (!m || !/[a-z]/i.test(m[1]) || !/\d/.test(m[3])) continue;
    rows.push({
      name: m[1],
      value: m[3],
      unit: m[4],
      range: m[5],
      flag: m[2] || m[6] || "",
    });
  }
  return rows;
}
export function reviewDocument(
  kind: string,
  draft: Fields,
  ocr: string,
  profile: string,
) {
  const lab = kind === "Lab",
    field = lab ? "Results" : "Medicines";
  const data: Fields = { ...draft, OCR: ocr };
  const warnings = new Set<string>(),
    issues = new Set<string>();
  const lines = ocr
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const patient = lines
    .map(
      (l) =>
        l.match(
          /^(?:patient(?: name)?\s*[:\-]\s*|(?=(?:Mr|Mrs|Ms|Miss)\.?\s))(.+)$/i,
        )?.[1],
    )
    .find(Boolean);
  // Never let a model-provided name suppress a mismatch on the printed header.
  const folded = clean(ocr);
  for (const k of ["Patient", "Laboratory", "Doctor", "Specimen", "Clinic"]) {
    if (data[k] && !folded.includes(clean(data[k]))) {
      data[k] = "";
      issues.add("Verify " + k + " on the original");
    }
  }
  if (
    patient &&
    (!data.Patient || identity(data.Patient) !== identity(patient))
  )
    data.Patient = patient;
  if (
    lab &&
    data.Notes &&
    /possible causes|used to evaluate/i.test(data.Notes)
  ) {
    data.Notes = "";
    warnings.add("General reference notes excluded. See the transcription.");
  }
  if (profile && data.Patient && identity(profile) !== identity(data.Patient))
    warnings.add(
      "Patient name differs from the selected profile. Verify the patient before saving.",
    );
  if (!data.Patient) warnings.add("Patient name missing");
  if (lab && !data.Laboratory) {
    const label = lines.find((l) => /^(?:laboratory|lab name)\s*:/i.test(l));
    const letterhead = lines.findIndex((l) => /^sample letterhead$/i.test(l));
    data.Laboratory =
      label?.split(":").slice(1).join(":").trim() ||
      (letterhead > 0 ? lines[letterhead - 1] : "");
    if (!data.Laboratory) warnings.add("Check the laboratory name.");
  }
  const pages = [...ocr.matchAll(/page\s+(\d+)\s*(?:of|\/)\s*(\d+)/gi)];
  const pageCount = new Set(pages.map((x) => x[1])).size;
  if (pages.some((m) => Number(m[2]) > pageCount))
    warnings.add("Possible missing pages. Check the complete document.");
  const dates = new Set(
    [...ocr.matchAll(/\b\d{1,4}[./-]\d{1,2}[./-]\d{1,4}\b/g)]
      .map((m) => calendar(m[0]))
      .filter(Boolean),
  );
  for (const k of ["Date", "Collection date", "Report date", "Follow-up"]) {
    if (
      data[k] &&
      !dates.has(data[k]) &&
      !/[a-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[a-z]{3,9}\s+\d{4}/i.test(ocr)
    ) {
      data[k] = "";
      warnings.add("Verify the printed " + k + ".");
    }
  }
  let time = "";
  for (const line of lines) {
    const m = line.match(
      /^(reported on|report date|collected on|collection date|date|prescription date)\s*[:\-]?\s*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4})(?:\s+(\d\d?):(\d\d)\s*(am|pm)?)?/i,
    );
    if (!m) continue;
    const key = /^report/i.test(m[1])
      ? "Report date"
      : /^collect/i.test(m[1])
        ? "Collection date"
        : "Date";
    if (!lab && key !== "Date") continue;
    const d = calendar(m[2]);
    if (!d) {
      warnings.add("Check ambiguous date " + m[2] + ".");
      continue;
    }
    data[key] = d;
    if (
      (lab ? key === "Report date" : key === "Date") &&
      m[3] &&
      +m[4] < 60 &&
      +m[3] < (m[5] ? 13 : 24)
    ) {
      const h = m[5] ? (+m[3] % 12) + (/pm/i.test(m[5]) ? 12 : 0) : +m[3];
      time = "T" + String(h).padStart(2, "0") + ":" + m[4];
    }
  }
  data.Date =
    (lab
      ? data["Report date"] || data.Date || data["Collection date"]
      : data.Date) || "";
  if (data.Date) data.Date += time;
  else warnings.add("Document date needs review.");
  const printed = lab ? table(ocr) : [];
  const generated: Fields[] = JSON.parse(data.Items || "[]");
  const rows = [...printed];
  function sameTest(printedName: string, name: string) {
    return (
      clean(printedName) === name ||
      clean(printedName).split(/,\s*/).includes(name)
    );
  }
  const seen = new Set<string>();
  for (const r of printed) {
    const id = JSON.stringify(r);
    if (seen.has(id))
      warnings.add(
        "Repeated printed result. Check sample dates before saving.",
      );
    seen.add(id);
  }
  const used = new Set<number>();
  const normalize = (s: string) =>
    clean(s)
      .replace(/(\.\d*?)0+$/, "$1")
      .replace(/\.$/, "");
  for (const row of generated) {
    const name = clean(row.name);
    const matching = printed.findIndex(
      (r, i) =>
        !used.has(i) &&
        sameTest(r.name, name) &&
        normalize(r.value) === normalize(row.value || ""),
    );
    if (matching >= 0) {
      used.add(matching);
      continue;
    }
    const evidence = lines.filter((line) =>
      (" " + clean(line).replace(/[,;:|]/g, " ") + " ").includes(
        " " + name.replace(/[,;:|]/g, " ") + " ",
      ),
    );
    if (printed.some((r) => sameTest(r.name, name))) {
      warnings.add(
        "Duplicate or conflicting entries detected. Check the printed rows.",
      );
      continue;
    }
    if (!evidence.length) {
      issues.add("Unmatched " + row.name);
      continue;
    }
    const candidate = { ...row };
    if (
      lab &&
      row.value &&
      !evidence.some((l) =>
        (" " + clean(l) + " ").includes(" " + clean(row.value) + " "),
      )
    ) {
      issues.add("Verify result for " + row.name);
      continue;
    }
    for (const [k, v] of Object.entries(candidate)) {
      if (!v || k === "name") continue;
      const found =
        k === "collected"
          ? dates.has(v)
          : evidence.some((l) =>
              (" " + clean(l) + " ").includes(" " + clean(v) + " "),
            );
      if (!found) {
        candidate[k] = "";
        issues.add("Verify " + k + " for " + row.name);
      }
    }
    if (rows.some((r) => JSON.stringify(r) === JSON.stringify(candidate))) {
      warnings.add("Possible duplicate. Verify repeated rows.");
      continue;
    }
    if (lab && !candidate.value) {
      issues.add("Missing value for " + row.name);
      continue;
    }
    rows.push(candidate);
  }
  if (printed.length > used.size)
    warnings.add(
      "Recovered rows from the transcription. Compare them with the image.",
    );
  const candidates = lines.filter((l) =>
    lab
      ? /\s[\d,.]+\s+\S+\s+(?:[<>]|[\d,.]+\s*[-–])/.test(l)
      : /\b\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|iu)\b/i.test(l),
  );
  const missed = candidates.filter(
    (l) => !rows.some((r) => clean(l).includes(clean(r.name))),
  );
  if (missed.length) issues.add(missed.length + " possible missing rows");
  if (!rows.length) issues.add("No confirmed " + field.toLowerCase() + " rows");
  if (lab && rows.some((r) => !r.unit || !r.range))
    issues.add("Check missing units or reference ranges");
  if (rows.length) data.Items = JSON.stringify(rows);
  else delete data.Items;
  data[field] =
    [
      ...rows.map((r) => Object.values(r).filter(Boolean).join(" ")),
      ...missed,
    ].join("\n") ||
    (draft[field] && folded.includes(clean(draft[field]))
      ? draft[field]
      : "") ||
    "";
  data.Uncertainty = [...warnings, ...issues, draft.Uncertainty]
    .filter(Boolean)
    .join(" ");
  return { data, issues: [...issues], count: rows.length };
}
