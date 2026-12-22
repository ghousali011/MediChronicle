import { useEffect, useState } from "react";
import { api, Data, date, useTask } from "../ui";

export function Operations() {
  const [report, show] = useState<Data>();
  const [data, save] = useState<Data>(),
    [days, windowDays] = useState(7);
  const { busy, notice, run } = useTask();
  async function load() {
    save(await api("operations", { window: days }));
  }
  useEffect(() => {
    run(load);
  }, [days]);
  if (!data) return notice;
  const p = data.policy;
  const stats = new Map<
    string,
    { calls: number; errors: number; tokens: number; ms: number }
  >();
  for (const r of data.stats) {
    const name = r.provider + " · " + r.model;
    const totals = stats.get(name) ?? { calls: 0, errors: 0, tokens: 0, ms: 0 };
    totals.calls += r._count;
    totals.errors += r.outcome === "success" ? 0 : r._count;
    totals.tokens += r._sum.tokens;
    totals.ms += r._sum.latency;
    stats.set(name, totals);
  }
  return (
    <>
      <section className="panel stack">
        <div className="spread">
          <h3>System monitoring</h3>
          <button disabled={busy} onClick={() => run(load)}>
            Refresh
          </button>
        </div>
        <small>
          {date(data.at)} · Database queries {data.elapsed} ms · Storage
          configured for {data.storage} · Reminder email{" "}
          {data.email ? "configured" : "off"}
        </small>
        <div className="cards">
          {Object.entries({
            "Live sessions": data.sessions,
            "Active links": data.links,
            "Pending file deletions": data.cleanup,
            "Ready keys": data.ready,
          }).map(([name, n]) => (
            <div key={name}>
              <p>{name}</p>
              <h2>{n}</h2>
            </div>
          ))}
        </div>
        <p>
          Last scheduled run {p?.checked ? date(p.checked) : "not recorded"} ·{" "}
          {p?.failed || 0} delivery failures · {p?.removed || 0} rows removed
        </p>
        {(!p?.checked || Date.now() - Date.parse(p.checked) > 26 * 3600000) && (
          <strong role="alert">
            Check the scheduler. No recent successful run.
          </strong>
        )}
        {(!data.ready || p?.failed > 0 || data.cleanup > 0) && (
          <strong role="alert">
            Review key availability, failed deliveries or pending deletions.
          </strong>
        )}
      </section>
      <section className="panel stack">
        <div className="spread">
          <h3>Deployment checks</h3>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                show(undefined);
                show(await api("deployment"));
              })
            }
          >
            Run checks
          </button>
        </div>
        <small>
          Verifies SMTP without sending mail and writes, reads and deletes a
          synthetic file. AI configuration checks do not call providers. Confirm
          bucket privacy and real delivery separately.
        </small>
        {notice}
        {report && (
          <div className="stack" aria-live="polite">
            <small>
              {date(report.at)}{" "}
              {report.revision && " · Build " + report.revision}
            </small>
            {report.checks.map((c: Data) => (
              <div key={c.name} className="line">
                <div className="spread">
                  <strong>{c.name}</strong>
                  <b className={c.ok ? "text-teal-800" : "text-red-700"}>
                    {c.ok ? "Passed" : "Needs attention"}
                  </b>
                </div>
                {!c.ok && <p>{c.help}</p>}
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="panel stack">
        <div className="spread">
          <h3>Provider performance</h3>
          <select
            aria-label="Analytics period"
            disabled={busy}
            value={days}
            onChange={(e) => windowDays(Number(e.target.value))}
          >
            {[1, 7, 30, 90].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
        </div>
        {!stats.size && <p>No provider calls in this period.</p>}
        {[...stats].map(([key, r]) => (
          <div className="line" key={key}>
            <strong>{key}</strong>
            <p>
              {r.calls} attempts · {r.errors} unsuccessful ·{" "}
              {Math.round((1 - r.errors / r.calls) * 100)}% success ·{" "}
              {r.tokens.toLocaleString()} tokens · {Math.round(r.ms / r.calls)}{" "}
              ms average
            </p>
          </div>
        ))}
      </section>
      <form
        className="panel stack"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(new FormData(e.currentTarget).get("days"));
          if (
            confirm(
              n
                ? "Permanently purge older AI usage and expired share logs on scheduled runs?"
                : "Stop scheduled historical deletion?",
            )
          )
            run(async () => {
              await api("retention", { days: n, confirmed: true });
              await load();
            });
        }}
      >
        <h3>Data retention</h3>
        <p>
          Expired sessions, registration tokens and rate limits are purged
          automatically. Historical cleanup covers AI usage and expired links
          including access logs. Clinical records and audit history are
          preserved.
        </p>
        <label>
          Keep usage and expired link history
          <select key={p?.days} name="days" defaultValue={p?.days || 0}>
            {[0, 30, 90, 180, 365].map((n) => (
              <option key={n} value={n}>
                {n ? n + " days" : "Indefinitely"}
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy}>Save retention policy</button>
        {notice}
      </form>
    </>
  );
}
export function Audit() {
  const [rows, save] = useState<Data[]>([]),
    [q, search] = useState(""),
    [page, go] = useState(0);
  const { notice, busy, run } = useTask();
  function load(n: number, text = q) {
    run(async () => {
      save(await api("auditHistory", { page: n, q: text }));
      search(text);
      go(n);
    });
  }
  useEffect(() => load(0), []);
  return (
    <>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          load(0, String(new FormData(e.currentTarget).get("q")));
        }}
      >
        <input
          name="q"
          aria-label="Search audit history"
          placeholder="Action or actor ID"
          maxLength={100}
        />
        <button disabled={busy}>Search</button>
      </form>
      {notice}
      {rows.slice(0, 50).map((r) => (
        <div key={r.id} className="panel">
          {date(r.at)} · {r.action}
          <p>Actor {r.actor}</p>
        </div>
      ))}
      <div className="spread">
        <button disabled={!page || busy} onClick={() => load(page - 1)}>
          Previous
        </button>
        Page {page + 1}
        <button
          disabled={rows.length <= 50 || busy}
          onClick={() => load(page + 1)}
        >
          Next
        </button>
      </div>
    </>
  );
}
