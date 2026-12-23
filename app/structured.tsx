import { plot } from "../lib/insights";
import { useState } from "react";
import { Data, Details, api, date, useTask } from "./ui";
import { usage, itemFields, linkable, supportsItems } from "../lib/items";

type Row = Record<string, string>;
const titles: Row = {
  generic: "Generic name",
  started: "Started",
  stopped: "Ended",
  use: "Reported use",
  effect: "Reported effect",
  reaction: "Reported reaction",
  flag: "Printed flag",
  range: "Reference range",
  collected: "Sample date",
};
export function additions(form: FormData) {
  return {
    visitId: form.get("visitId") ?? undefined,
    items: form.has("items")
      ? JSON.parse(String(form.get("items")))
      : undefined,
  };
}
export function VisitSelect({
  visits,
  entry,
  kind,
}: {
  visits: Data[];
  entry?: Data;
  kind: string;
}) {
  if (!linkable(kind) || !visits.length) return null;
  return (
    <label>
      Related visit (optional)
      <select name="visitId" defaultValue={entry?.visitId || ""}>
        <option value="">No linked visit</option>
        {visits.map((v) => (
          <option key={v.id} value={v.id}>
            {v.date.slice(0, 10)} ·{" "}
            {v.data.Doctor || v.data.Hospital || "Visit"} · {v.data.Reason}
          </option>
        ))}
      </select>
    </label>
  );
}
export function ItemEditor({
  kind,
  data,
  existing,
}: {
  kind: string;
  data: Data;
  existing?: Row[];
}) {
  const lab = kind === "Lab",
    field = lab ? "Results" : "Medicines",
    noun = lab ? "test" : "medicine";
  const [rows, set] = useState<Row[]>(() =>
    existing?.length ? existing : data.Items ? JSON.parse(data.Items) : [],
  );
  const [expanded, expand] = useState<number[]>([]);
  const [wholeUse, selectUse] = useState<string>(
    data["Medicine use"] === "See individual medicines"
      ? "Unknown"
      : data["Medicine use"] || usage[0],
  );
  const [raw, write] = useState<string>(data[field] || "");
  if (!supportsItems(kind)) return null;
  function add() {
    if (!rows.length && raw.trim()) {
      set(
        raw
          .split(/\r?\n/)
          .filter((s) => s.trim())
          .map((name): Row => (lab ? { name } : { name, use: wholeUse })),
      );
      return;
    }
    set([...rows, { name: "" }]);
  }
  return (
    <section className="panel stack itemReview">
      <div className="spread">
        <h3>{lab ? "Lab observations" : "Prescription medicines"}</h3>
        <span className="badge">{rows.length} structured</span>
      </div>
      <input type="hidden" name="items" value={JSON.stringify(rows)} />
      {!rows.length ? (
        <>
          <label>
            {field} · free text
            <textarea
              name={field}
              value={raw}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          {!lab && (
            <label>
              Use across the prescription
              <select
                name="Medicine use"
                value={wholeUse}
                onChange={(e) => selectUse(e.target.value)}
              >
                {usage
                  .filter(
                    (u) =>
                      !["Completed", "Currently taking", "Stopped"].includes(u),
                  )
                  .map((u) => (
                    <option key={u}>{u}</option>
                  ))}
              </select>
            </label>
          )}
          {raw.trim() && (
            <small>
              One row per line. Review names and move values into the correct
              fields. No values are inferred.
            </small>
          )}
        </>
      ) : (
        <>
          {raw && (
            <details>
              <summary>Review draft text</summary>
              <p style={{ whiteSpace: "pre-wrap" }}>{raw}</p>
            </details>
          )}
          <small>
            {lab
              ? "Keep units, ranges and flags exactly as printed."
              : "Confirm actual use only if known. An order alone does not establish use."}{" "}
            Saving uses the rows below. Check for omissions before saving.
          </small>
          {raw && (
            <button
              type="button"
              onClick={() => {
                if (confirm("Discard row edits and return to the draft text?"))
                  set([]);
              }}
            >
              Use draft text instead
            </button>
          )}
          <div className={"reviewRows " + (lab ? "testsGrid" : "medGrid")}>
            {rows.map((row, i) => (
              <fieldset
                className={
                  "line reviewRow " +
                  (row.flag?.trim() ? "printedFlag " : "") +
                  (expanded.includes(i) ? "expanded" : "")
                }
                key={i}
              >
                <legend>
                  {lab ? "Test" : "Medicine"} {i + 1}
                </legend>
                <div className="grid2">
                  {itemFields(kind).map((k) => {
                    const label =
                      k === "name"
                        ? lab
                          ? "Test name"
                          : "Medicine name"
                        : titles[k] || k[0].toUpperCase() + k.slice(1);
                    function update(v: string) {
                      set(rows.map((r, j) => (i === j ? { ...r, [k]: v } : r)));
                    }
                    return (
                      <label
                        className={
                          (lab
                            ? ["name", "value", "unit", "range", "flag"]
                            : ["name", "strength", "dose", "frequency", "use"]
                          ).includes(k)
                            ? ""
                            : "extraField"
                        }
                        key={k}
                      >
                        {label}
                        {k === "use" ? (
                          <select
                            value={row.use || usage[0]}
                            onChange={(e) => update(e.target.value)}
                          >
                            {usage.map((u) => (
                              <option key={u}>{u}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            required={k === "name"}
                            maxLength={2000}
                            value={row[k] || ""}
                            type={
                              ["started", "stopped", "collected"].includes(k) &&
                              (!row[k] || /^\d{4}-\d\d-\d\d$/.test(row[k]))
                                ? "date"
                                : "text"
                            }
                            onChange={(e) => update(e.target.value)}
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
                <div className="row">
                  <button
                    type="button"
                    aria-expanded={expanded.includes(i)}
                    onClick={() =>
                      expand(
                        expanded.includes(i)
                          ? expanded.filter((n) => n !== i)
                          : [...expanded, i],
                      )
                    }
                  >
                    {expanded.includes(i) ? "Less" : "Details"}
                  </button>
                  <button
                    className="danger"
                    type="button"
                    onClick={() => {
                      if (
                        rows.length === 1 &&
                        raw &&
                        !confirm(
                          "Remove all rows and clear the original text from this draft?",
                        )
                      )
                        return;
                      if (rows.length === 1) write("");
                      set(rows.filter((_, j) => i !== j));
                    }}
                  >
                    Remove {noun} {i + 1}
                  </button>
                </div>
              </fieldset>
            ))}
          </div>
        </>
      )}
      <button type="button" onClick={add}>
        {!rows.length && raw.trim() ? "Organize text into rows" : "Add " + noun}
      </button>
    </section>
  );
}
export function Revisions({ entry }: { entry: Data }) {
  const [versions, set] = useState<Data[]>();
  const { busy, run, notice } = useTask();
  return (
    <div className="stack">
      <button
        disabled={busy}
        onClick={() =>
          versions
            ? set(undefined)
            : run(async () =>
                set(
                  await api("revisions", {
                    profileId: entry.profileId,
                    id: entry.id,
                  }),
                ),
              )
        }
      >
        {versions ? "Hide revisions" : "Revision history"}
      </button>
      {notice}
      {versions && !versions.length && (
        <small>No previous versions recorded.</small>
      )}
      {versions?.map((r) => {
        const { _localTime, ...fields } = r.snapshot.data;
        return (
          <details className="panel" key={r.version}>
            <summary>Replaced {date(r.saved)}</summary>
            <p>
              Event · {date(r.snapshot.date)} · {r.snapshot.status}
            </p>
            <Details data={fields} />
          </details>
        );
      })}
    </div>
  );
}
export function LabTrends({
  records,
  show,
}: {
  records: Data[];
  show: (e: Data) => void;
}) {
  const groups = new Map<string, { row: Row; e: Data; day: string }[]>();
  for (const e of records)
    if (e.kind === "Lab")
      for (const row of e.items || []) {
        const key = JSON.stringify([
          row.name.trim().toLowerCase(),
          row.unit.trim(),
          (row.specimen || e.data.Specimen || "").trim().toLowerCase(),
        ]);
        const rows = groups.get(key) || [];
        rows.push({
          row,
          e,
          day:
            row.collected ||
            e.data["Collection date"] ||
            e.data["Report date"] ||
            e.date.slice(0, 10),
        });
        groups.set(key, rows);
      }
  const [selection, choose] = useState("");
  const [windowDays, setDays] = useState(0);
  const [flagged, onlyFlags] = useState(false);
  const tests = [...groups.keys()];
  if (!tests.length) return null;
  const active = groups.has(selection) ? selection : tests[0];
  const all = groups.get(active)!.sort((a, b) => a.day.localeCompare(b.day));
  const end = Date.parse(all.at(-1)!.day);
  const points = all.filter(
    (p) => !windowDays || end - Date.parse(p.day) < windowDays * 86400000,
  );
  const chart = plot(points);
  const latest = points.at(-1)!;
  const visible = points.filter((p) => !flagged || p.row.flag);
  return (
    <section className="panel stack">
      <h3>Lab trends</h3>
      <select
        aria-label="Compare test"
        value={active}
        onChange={(e) => {
          choose(e.target.value);
          onlyFlags(false);
        }}
      >
        {tests.map((k) => (
          <option value={k} key={k}>
            {JSON.parse(k).filter(Boolean).join(" · ")}
          </option>
        ))}
      </select>
      <select
        aria-label="Lab history window"
        value={windowDays}
        onChange={(e) => setDays(Number(e.target.value))}
      >
        <option value={0}>All results</option>
        {[30, 90, 180, 365].map((n) => (
          <option key={n} value={n}>
            {n} days ending on latest result
          </option>
        ))}
      </select>
      <div className="spread" aria-live="polite">
        <strong>
          {points.length} results · {points[0].day} – {latest.day}
        </strong>
        {chart && (
          <span>
            {points[0].row.value} → {latest.row.value} {latest.row.unit}
          </span>
        )}
      </div>
      {!chart && (
        <small>
          Charts require numeric results with a unit on at least two distinct
          dates and one value per day.
        </small>
      )}
      {chart && (
        <div>
          <small>
            Observed range · {chart.low} – {chart.high} {points[0].row.unit} ·
            ordered by sample or report date
          </small>
          <svg
            viewBox="0 0 360 120"
            style={{ width: "100%", maxHeight: 190 }}
            role="img"
            aria-label="Results in chronological order, listed below"
          >
            <polyline
              stroke="#007763"
              strokeWidth="2"
              fill="none"
              points={chart.xy.join(" ")}
            />
            {chart.xy.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="4" fill="#007763">
                <title>
                  {points[i].day} · {points[i].row.value} {points[i].row.unit}
                </title>
              </circle>
            ))}
          </svg>
        </div>
      )}
      <small>
        Grouped by test name, unit and specimen. Check methods and reference
        ranges before comparing.
      </small>
      <label className="row">
        <input
          type="checkbox"
          checked={flagged}
          onChange={(e) => onlyFlags(e.target.checked)}
        />
        List only results with a recorded flag (
        {points.filter((p) => p.row.flag).length})
      </label>
      {!visible.length && (
        <small>
          No flags recorded in this period. Missing flags do not imply normal
          results.
        </small>
      )}
      {visible.reverse().map(({ row, e, day }, i) => (
        <button key={i} className="spread" onClick={() => show(e)}>
          <span>
            {day} ·{" "}
            {row.collected || e.data["Collection date"]
              ? "Sample"
              : e.data["Report date"]
                ? "Report"
                : "Record"}
          </span>
          <strong>
            {row.value || "—"} {row.unit}
          </strong>
          <small>{[row.range, row.flag].filter(Boolean).join(" · ")}</small>
        </button>
      ))}
    </section>
  );
}

export function Directory({
  records,
  show,
}: {
  records: Data[];
  show: (e: Data) => void;
}) {
  const [search, find] = useState("");
  const titles = new Map<string, string>();
  const groups = new Map<string, Data[]>();
  for (const e of records) {
    const d = e.data;
    for (const name of [d.Doctor, d.Hospital || d.Clinic || d.Laboratory]) {
      if (!name) continue;
      const key = name.trim().toLowerCase();
      if (!titles.has(key)) titles.set(key, name.trim());
      if (!groups.has(key)) groups.set(key, []);
      if (groups.get(key)!.at(-1) !== e) groups.get(key)!.push(e);
    }
  }
  return (
    <details className="panel">
      <summary>Doctors and facilities · {groups.size}</summary>
      <div className="stack">
        <input
          type="search"
          aria-label="Find doctor or facility"
          placeholder="Find a doctor, specialty or facility"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {[...groups]
          .filter(([k, list]) =>
            [k, ...list.map((e) => e.data.Specialty)]
              .join(" ")
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .map(([key, list]) => (
            <details key={key}>
              <summary>
                {titles.get(key)} · {list.length} records
              </summary>
              {list.map((e) => (
                <button key={e.id} onClick={() => show(e)}>
                  {e.date.slice(0, 10)} · {e.kind} ·{" "}
                  {e.data.Doctor || e.data.Laboratory} {e.data.Specialty}
                </button>
              ))}
            </details>
          ))}
      </div>
    </details>
  );
}
