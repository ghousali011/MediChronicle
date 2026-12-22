import { useState } from "react";
import { Activity, ChevronLeft, ChevronRight } from "lucide-react";
import type { Data } from "./ui";
import { activity, monthIndex } from "../lib/insights";
import { kinds } from "../lib/fields";

export function RecordActivity({
  records,
  show,
}: {
  records: Data[];
  show: (r: Data) => void;
}) {
  const [kind, filter] = useState("");
  const [length, resize] = useState(6);
  const [offset, page] = useState(0);
  const [selection, choose] = useState("");
  const entries = records.filter(
    (r): r is Data & { date: string; kind: string } => kinds.includes(r.kind),
  );
  const types = [...new Set(entries.map((r) => r.kind))];
  const active = types.includes(kind) ? kind : "";
  const rows = entries.filter((r) => !active || r.kind === active);
  if (!rows.length) return null;
  const first = rows.reduce(
    (min, e) => Math.min(min, monthIndex(e.date)),
    Infinity,
  );
  const last = rows.reduce(
    (max, e) => Math.max(max, monthIndex(e.date)),
    -Infinity,
  );
  const skip = Math.min(offset, Math.floor((last - first) / length) * length);
  const months = activity(rows, last - skip, length);
  const peak = Math.max(1, ...months.map((m) => m.rows.length));
  const selected = months.find((m) => m.label === selection);
  function move(n: number) {
    page(n);
    choose("");
  }
  return (
    <section className="panel stack">
      <div className="spread">
        <h3 className="row">
          <Activity size={19} />
          Record activity
        </h3>
        <div className="row">
          <button
            disabled={last - skip - length < first}
            aria-label="Earlier months"
            onClick={() => move(skip + length)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            disabled={!skip}
            aria-label="Later months"
            onClick={() => move(skip - length)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="grid2">
        <select
          aria-label="Activity record type"
          value={active}
          onChange={(e) => {
            filter(e.target.value);
            move(0);
          }}
        >
          <option value="">All record types</option>
          {types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select
          aria-label="Activity window"
          value={length}
          onChange={(e) => {
            resize(Number(e.target.value));
            move(0);
          }}
        >
          <option value={6}>6 months</option>
          <option value={12}>12 months</option>
        </select>
      </div>
      <small aria-live="polite">
        {months[0].label} – {months.at(-1)!.label} ·{" "}
        {months.reduce((n, m) => n + m.rows.length, 0)} records · Select a month
        to review
      </small>
      <div className="monthBars">
        {months.map(({ label, rows }) => (
          <button
            key={label}
            aria-label={label + " · " + rows.length + " records"}
            disabled={!rows.length}
            aria-pressed={selection === label}
            onClick={() => choose(selection === label ? "" : label)}
          >
            {rows.length}
            <span style={{ height: Math.max(2, (rows.length / peak) * 82) }} />
            <small>{label.slice(5)}</small>
          </button>
        ))}
      </div>
      {selected && (
        <div className="stack monthDetails">
          <strong>
            {selected.label} · {selected.rows.length} records
          </strong>
          {selected.rows.map((e) => (
            <button
              key={e.id || e.ref}
              className="spread"
              onClick={() => show(e)}
            >
              {e.date.slice(0, 10)} · {e.kind}{" "}
              <small>
                {e.data.Doctor ||
                  e.data.Laboratory ||
                  e.data.Medicine ||
                  e.data.Symptom ||
                  "Open record"}
              </small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
