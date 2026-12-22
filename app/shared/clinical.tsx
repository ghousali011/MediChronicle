import { LabTrends } from "../structured";
import { useState } from "react";
import { Printer, Sparkles, MessagesSquare } from "lucide-react";
import { api, Data, useTask } from "../ui";
import { patterns } from "../../lib/care";
import { clinicalModes, clinicalQuestions } from "../../lib/clinical";

type Item = Data & {
  id: string;
  source: number;
  kind: string;
  date: string;
  data: Record<string, string>;
};
type Mode = (typeof clinicalModes)[number];
type Props = {
  view: Data;
  show: (item: Data) => void;
  discuss: (mode: Mode, question: string) => void;
};
const stamp = (e: Item) => e.date.slice(0, 10);
function provenance(e: Item) {
  if (e.kind === "Memory") return "Patient report";
  return e.status === "Patient verified"
    ? "Patient-reviewed transcription"
    : e.status;
}
function Evidence({ item, show }: { item: Item; show: Props["show"] }) {
  return (
    <button className="evidence" onClick={() => show(item)}>
      [{item.source}] {stamp(item)} · {item.kind} · {provenance(item)}
    </button>
  );
}
function medication(e: Item) {
  const d = e.data;
  if (e.kind === "Prescription" || e.kind === "Visit")
    return [
      d.Medicines || d.Prescription,
      d["Medicine use"] || "Use unconfirmed",
    ];
  if (e.kind === "Prescribed")
    return [
      [
        d.Medicine,
        d.Brand,
        d.Generic,
        d.Strength,
        d.Dosage,
        d.Frequency,
        d.Duration,
      ]
        .filter(Boolean)
        .join(" · "),
      "Prescribed · use unconfirmed",
    ];
  if (e.kind === "Taken" || e.kind === "Memory")
    return [
      [d.Medicine, d.Strength, d["Actual dose"]].filter(Boolean).join(" · "),
      [
        e.kind === "Taken" ? "Reported use" : "Patient note",
        d.Effect,
        d.Reaction,
        d["Side effects"],
      ]
        .filter(Boolean)
        .join(" · "),
    ];
  return [];
}
export function Review({ view, show, discuss }: Props) {
  const records: Item[] = view.records;
  const [query, set] = useState("");
  const [chosen, pick] = useState<number[]>([]);
  const filtered = records.filter((e) =>
    [e.kind, e.date, ...Object.values(e.data)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const topics = patterns(records);
  const sections: {
    title: string;
    mode: Mode;
    rows: { e: Item; text: string; note?: string }[];
  }[] = [
    {
      title: "Medication history",
      mode: "Medication reconciliation",
      rows: records.flatMap((e) => {
        const [text, note] = medication(e);
        return text ? [{ e, text, note }] : [];
      }),
    },
    {
      title: "Lab results by date",
      mode: "Lab trends",
      rows: records
        .filter((e) => e.kind === "Lab" && e.data.Results)
        .map((e) => ({ e, text: e.data.Results, note: e.data.Laboratory })),
    },
    {
      title: "Follow-up dates",
      mode: "Care gaps",
      rows: records
        .filter((e) => e.data["Follow-up"])
        .map((e) => ({
          e,
          text: e.data["Follow-up"],
          note:
            e.kind === "Memory"
              ? "Patient check-in"
              : "Recorded follow-up · verify completion",
        }))
        .sort((a, b) => a.text.localeCompare(b.text)),
    },
    {
      title: "Patient observations",
      mode: "Symptom timeline",
      rows: records
        .filter((e) => e.kind === "Memory" || e.kind === "Symptom")
        .map((e) => ({
          e,
          text: [e.data.Symptom, e.data.Notes, e.data["Check-ins"]]
            .filter(Boolean)
            .join("\n"),
          note: e.data.Outcome,
        })),
    },
  ];
  return (
    <section className="stack">
      <div className="panel stack">
        <LabTrends records={records} show={(e) => show(e as Item)} />
        <span className="eyebrow">Clinical review · Shared records only</span>
        <h2>Compare records</h2>
        <label>
          Find a record
          <input
            type="search"
            value={query}
            placeholder="Medicine, test, condition or date"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <div className="reviewList">
          {filtered.map((e) => (
            <label key={e.source} className="row">
              <input
                type="checkbox"
                checked={chosen.includes(e.source)}
                disabled={chosen.length === 2 && !chosen.includes(e.source)}
                onChange={(ev) =>
                  pick(
                    ev.target.checked
                      ? [...chosen, e.source]
                      : chosen.filter((n) => n !== e.source),
                  )
                }
              />
              [{e.source}] {stamp(e)} · {e.kind} ·{" "}
              {String(Object.values(e.data).find(Boolean) || "").slice(0, 60)}
            </label>
          ))}
          {!filtered.length && <p>No matching records</p>}
        </div>
        <div className="spread">
          <small>
            {chosen.length} of 2 selected · Check original units and reference
            ranges.
          </small>
          <button disabled={!chosen.length} onClick={() => pick([])}>
            Clear selection
          </button>
        </div>
        {chosen.length > 0 && (
          <div className="grid2">
            {chosen
              .map((n) => records[n - 1])
              .map((e) => (
                <article className="stack line" key={e.source}>
                  <Evidence item={e} show={show} />
                  {Object.entries(e.data)
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k}>
                        <strong>{k}</strong>
                        <p>{v}</p>
                      </div>
                    ))}
                </article>
              ))}
          </div>
        )}
        {chosen.length === 2 && view.scope.includes("Questions") && (
          <button
            className="primary"
            onClick={() =>
              discuss(
                "General review",
                "Compare sources [" +
                  chosen[0] +
                  "] and [" +
                  chosen[1] +
                  "]. Identify changes, uncertainties and any incompatible measurements. Cite dates and sources.",
              )
            }
          >
            Prepare comparison in chat
          </button>
        )}
      </div>
      {topics.length > 0 && (
        <div className="panel stack">
          <h3>Recurring mentions</h3>
          <small>
            Mentions can include negative findings and repeated documentation of
            one episode.
          </small>
          {topics.map((t) => (
            <details key={t.label}>
              <summary>
                {t.label} · {t.days} dates
              </summary>
              <div className="row">
                {t.items.map((e) => (
                  <Evidence key={e.source} item={e} show={show} />
                ))}
              </div>
            </details>
          ))}
        </div>
      )}
      {sections
        .filter((s) => s.rows.length)
        .map((s) => (
          <details className="panel" key={s.title}>
            <summary>
              {s.title} · {s.rows.length}
            </summary>
            <div className="stack">
              {view.scope.includes("Questions") && (
                <button
                  onClick={() => discuss(s.mode, clinicalQuestions[s.mode][0])}
                >
                  <MessagesSquare size={16} />
                  Discuss in chat
                </button>
              )}
              {s.rows.map(({ e, text, note }) => (
                <div key={e.source} className="line">
                  <Evidence item={e} show={show} />
                  <p>{text}</p>
                  {note && <small>{note}</small>}
                </div>
              ))}
            </div>
          </details>
        ))}
    </section>
  );
}

export function Handover({
  view,
  show,
  report,
  save,
}: {
  view: Data;
  show: Props["show"];
  report?: Data;
  save: (result: Data) => void;
}) {
  const { run, busy, notice } = useTask();
  const records: Item[] = view.records;
  const { token, snapshot, data } = view;
  const [started] = useState(new Date().toISOString());
  const identity = [
    data.Name,
    data["Birth date"],
    data.Gender,
    data["Blood group"],
  ]
    .filter(Boolean)
    .join(" · ");
  const reactions = records.filter(
    (e) =>
      e.kind === "Allergy" ||
      e.data.Reaction ||
      e.data["Side effects"] ||
      e.items?.some((r: Data) => r.reaction),
  );
  const follow = records
    .filter((e) => e.data["Follow-up"])
    .sort((a, b) => a.data["Follow-up"].localeCompare(b.data["Follow-up"]));
  const cited = records.filter((e) => report?.sources.includes(e.source));
  async function print() {
    await api("sharedPrint", { token, snapshot });
    if (
      Date.now() >= Date.parse(view.expires) ||
      !document.getElementById("handover")
    )
      throw Error("Reopen the share before printing.");
    // Browser print headers can contain the current URL. Remove the private fragment.
    const url = location.href;
    history.replaceState(history.state, "", location.pathname);
    document.body.classList.add("printingHandover");
    try {
      window.print();
    } finally {
      document.body.classList.remove("printingHandover");
      history.replaceState(history.state, "", url);
    }
  }
  return (
    <section className="stack" id="handover">
      <div className="panel stack controls">
        <div className="spread">
          {view.scope.includes("Summary") && !report && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const result = await api("sharedHandover", {
                    token,
                    snapshot,
                  });
                  save({ ...result, at: new Date().toISOString() });
                })
              }
            >
              <Sparkles size={16} />
              Draft AI handover
            </button>
          )}
          <button disabled={busy} onClick={() => run(print)}>
            <Printer size={17} />
            Print or save PDF
          </button>
        </div>
        <small>
          Review before printing. Keep copies secure. They will remain available
          after the link expires.
        </small>
        {notice}
      </div>
      <article className="panel stack report">
        <span className="eyebrow">MediChronicle · Confidential</span>
        <h2>Clinical handover</h2>
        <strong>{identity || "Patient identifiers not supplied"}</strong>
        <small>
          {new Date(report?.at || started).toLocaleString()} · {records.length}{" "}
          shared records{" "}
          {records.length > 0 &&
            " · " +
              stamp(records[records.length - 1]) +
              " to " +
              stamp(records[0])}
        </small>
        <p>
          Partial history supplied by the patient. Confirm identity, allergies
          and current medicines directly. Missing information does not establish
          absence.
        </p>
        <section className="line">
          <h3>Allergies and reported reactions</h3>
          {data.Allergies && <p>Profile · {data.Allergies}</p>}
          {!data.Allergies && !reactions.length && (
            <p>No details supplied in the shared allergy or reaction fields.</p>
          )}
          {reactions.map((e) => (
            <div key={e.source}>
              <Evidence item={e} show={show} />
              <p>
                {[
                  e.data.Allergen,
                  e.data.Medicine,
                  e.data.Reaction,
                  e.data["Side effects"],
                  e.data["Reaction severity"],
                  e.data.Certainty,
                  ...(e.items || [])
                    .filter((r: Data) => r.reaction)
                    .map(
                      (r: Data) =>
                        r.name + " · reported reaction " + r.reaction,
                    ),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          ))}
        </section>
        {data.Conditions && (
          <section>
            <h3>Reported conditions</h3>
            <p>{data.Conditions}</p>
          </section>
        )}
        {report ? (
          <section className="line">
            <h3>AI draft · Verify with original records</h3>
            <p>{report.answer}</p>
            <h3>Referenced evidence</h3>
            {cited.length ? (
              cited.map((e) => <Evidence key={e.source} item={e} show={show} />)
            ) : (
              <p>
                No verified record links returned. Check the draft manually.
              </p>
            )}
          </section>
        ) : (
          <section className="line">
            <h3>Recent history</h3>
            <small>Latest five shared entries · No AI synthesis</small>
            {records.slice(0, 5).map((e) => (
              <div key={e.source}>
                <Evidence item={e} show={show} />
                <p>
                  {[
                    e.data["Documented diagnosis"],
                    e.data.Diagnosis,
                    e.data.Condition,
                    e.data.Symptom,
                    e.data.Results,
                    e.data.Notes,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
            <h3>Latest medication entries</h3>
            {records
              .filter((e) => medication(e)[0])
              .slice(0, 5)
              .map((e) => (
                <div key={e.source}>
                  <Evidence item={e} show={show} />
                  <p>{medication(e).join(" · ")}</p>
                </div>
              ))}
          </section>
        )}
        <section className="line">
          <h3>Recorded follow-ups</h3>
          {!follow.length && <p>No dates supplied.</p>}
          {follow.map((e) => (
            <div key={e.source}>
              <strong>
                {e.data["Follow-up"]} ·{" "}
                {e.kind === "Memory"
                  ? "Patient check-in"
                  : "Confirm completion"}
              </strong>{" "}
              <Evidence item={e} show={show} />
            </div>
          ))}
        </section>
        <small>
          Patient review of a transcription does not establish clinical
          verification. This handover is not a diagnosis or treatment plan.
        </small>
      </article>
    </section>
  );
}
