"use client";
import { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { api, Data, date, Logo, useTask } from "../ui";
import { formats, tasks } from "../../lib/fields";
import {
  Activity,
  Users,
  KeyRound,
  Brain,
  ChartColumn,
  Settings,
  ShieldCheck,
} from "lucide-react";
const tabs = [
  "Overview",
  "Users",
  "Gemini API keys",
  "Models & prompts",
  "AI usage",
  "Upload settings",
  "Audit logs",
];
const icons = [
  Activity,
  Users,
  KeyRound,
  Brain,
  ChartColumn,
  Settings,
  ShieldCheck,
];
const split = (s: string) =>
  s
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
export default function Admin() {
  const [data, save] = useState<Data>(),
    [tab, select] = useState(0),
    [query, search] = useState("");
  const { notice, busy, run, set } = useTask();
  async function load() {
    const u = await api("me").catch(() => null);
    if (!u?.admin) {
      location.replace("/");
      return;
    }
    save(await api("overview"));
  }
  useEffect(() => {
    run(load);
  }, []);
  function act(action: string, body: Data) {
    run(async () => {
      await api(action, body);
      await load();
      set(body.test ? "Model checks passed" : "Saved");
    });
  }
  if (!data) return <main>{notice}</main>;
  const { accounts, usage, keys, config } = data;
  const sum = (k: string) =>
    accounts.reduce((n: number, a: Data) => n + a[k], 0);
  const success = usage.filter((r: Data) => r.outcome === "success").length;
  const active = accounts.filter((a: Data) => !a.suspended).length;
  return (
    <div className="shell">
      <aside>
        <Logo />
        <nav>
          {tabs.map((t, i) => {
            const Icon = icons[i];
            return (
              <button
                className={i === tab ? "selected" : ""}
                key={t}
                onClick={() => {
                  select(i);
                  set("");
                }}
              >
                <Icon size={18} />
                {t}
              </button>
            );
          })}
        </nav>
      </aside>
      <main className="stack">
        <header className="spread">
          <div>
            <span className="eyebrow">Administration</span>
            <h1>{tabs[tab]}</h1>
          </div>
          <button
            onClick={() =>
              run(async () => {
                await api("logout");
                location.replace("/");
              })
            }
          >
            Sign out
          </button>
        </header>
        {notice}
        {tab === 0 && (
          <>
            <div className="cards">
              {Object.entries({
                Accounts: accounts.length,
                Active: active,
                Suspended: accounts.length - active,
                Profiles: sum("profiles"),
                Entries: sum("records"),
                Documents: sum("documents"),
                "Storage MB": (sum("bytes") / 1e6).toFixed(2),
                "Enabled keys": keys.filter((k: Data) => k.enabled).length,
              }).map(([label, n]) => (
                <div className="panel" key={label}>
                  <p>{label}</p>
                  <h2>{n}</h2>
                </div>
              ))}
            </div>
            <h3>Recent system events</h3>
          </>
        )}
        {tab === 1 && (
          <>
            <input
              type="search"
              placeholder="Search account, email, active or suspended"
              onChange={(e) => search(e.target.value.toLowerCase())}
            />
            {accounts
              .filter((a: Data) =>
                (
                  a.name +
                  " " +
                  a.email +
                  " " +
                  a.id +
                  " " +
                  (a.suspended ? "suspended" : "active")
                )
                  .toLowerCase()
                  .includes(query),
              )
              .map((a: Data) => (
                <section className="panel stack" key={a.id}>
                  <div className="spread">
                    <h3>
                      {a.name} · {a.email}
                    </h3>
                    <button
                      onClick={() =>
                        act("suspend", { id: a.id, suspended: !a.suspended })
                      }
                    >
                      {a.suspended ? "Activate" : "Suspend"}
                    </button>
                  </div>
                  <small>
                    {a.id} · Joined {date(a.created)} · Last login{" "}
                    {a.login ? date(a.login) : "Never"}
                  </small>
                  <p>
                    {a.profiles} profiles · {a.records} entries · {a.documents}{" "}
                    documents · {a.bytes} bytes
                  </p>
                </section>
              ))}
          </>
        )}
        {tab === 2 && (
          <>
            <form
              className="panel stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                const b = Object.fromEntries(new FormData(f));
                act("addKey", { ...b, models: split(String(b.models)) });
                f.reset();
              }}
            >
              <h3>Add a server key</h3>
              <label>
                Label
                <input required name="label" />
              </label>
              <label>
                API key
                <input type="password" autoComplete="off" name="key" required />
              </label>
              <label>
                Allowed model IDs, comma separated
                <input name="models" defaultValue={config.models.join(", ")} />
              </label>
              <button className="primary" disabled={busy}>
                Save disabled key
              </button>
            </form>
            {keys.map((k: Data) => (
              <form
                className="panel stack"
                key={k.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  act("updateKey", {
                    id: k.id,
                    models: split(String(f.get("models"))),
                    enabled: f.has("enabled"),
                    test:
                      (e.nativeEvent as SubmitEvent).submitter?.id === "test",
                  });
                }}
              >
                <h3>
                  {k.label} ••••{k.suffix}
                </h3>
                <p>
                  {k.error || "No current errors"} · Last success{" "}
                  {k.success ? date(k.success) : "never"} · Cooldown{" "}
                  {k.cooldown ? date(k.cooldown) : "none"}
                </p>
                <label>
                  Model permissions
                  <input name="models" defaultValue={k.models.join(", ")} />
                </label>
                <label className="row">
                  <input
                    type="checkbox"
                    name="enabled"
                    defaultChecked={k.enabled}
                  />
                  Enabled
                </label>
                <div className="row">
                  <button disabled={busy}>Save permissions</button>
                  <button disabled={busy} id="test">
                    Test models
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() =>
                      confirm("Delete key?") && act("deleteKey", { id: k.id })
                    }
                  >
                    Delete
                  </button>
                </div>
              </form>
            ))}
          </>
        )}
        {tab === 3 && (
          <form
            className="stack panel"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const map = (key: string) =>
                Object.fromEntries(tasks.map((t) => [t, f.get(key + t)]));
              act("configure", {
                data: {
                  ...config,
                  models: split(String(f.get("models"))),
                  mapping: map("model"),
                  prompts: map("prompt"),
                },
              });
            }}
          >
            <label>
              Enabled model IDs, comma separated
              <input name="models" defaultValue={config.models.join(", ")} />
            </label>
            <p>
              Removing a model disables all routes that use it. Safety and
              extraction rules remain fixed.
            </p>
            {tasks.map((t) => (
              <div className="stack line" key={t}>
                <h3>{t}</h3>
                <label>
                  Model
                  <input
                    required
                    name={"model" + t}
                    defaultValue={config.mapping[t]}
                  />
                </label>
                <label>
                  Additional prompt guidance
                  <textarea
                    name={"prompt" + t}
                    defaultValue={config.prompts[t]}
                  />
                </label>
              </div>
            ))}
            <button className="primary">Save model and prompt settings</button>
            <details>
              <summary>Configuration history</summary>
              {data.versions.map((v: Data) => (
                <details key={v.id}>
                  <summary>
                    {date(v.at)} · {v.actor}
                  </summary>
                  <p>{JSON.stringify(v.data, null, 2)}</p>
                </details>
              ))}
            </details>
          </form>
        )}
        {tab === 4 && (
          <>
            <p>
              Latest {usage.length} attempts (up to 500) · {success} successful
              · {usage.length - success} errors ·{" "}
              {usage.reduce((n: number, r: Data) => n + r.tokens, 0)} tokens ·{" "}
              {Math.round(
                usage.reduce((n: number, r: Data) => n + r.latency, 0) /
                  (usage.length || 1),
              )}{" "}
              ms average
            </p>
            <div className="grid2">
              {["model", "at", "outcome"].map((field) => (
                <section key={field} className="panel">
                  <h3>Attempts by {field === "at" ? "day" : field}</h3>
                  {Object.entries(
                    usage.reduce((counts: Record<string, number>, r: Data) => {
                      const k = field === "at" ? r.at.slice(0, 10) : r[field];
                      counts[k] = (counts[k] || 0) + 1;
                      return counts;
                    }, {}),
                  ).map(([k, v]) => (
                    <p key={k}>
                      {k} · {String(v)}
                    </p>
                  ))}
                </section>
              ))}
            </div>
            <p>
              Retries {usage.filter((r: Data) => r.retry > 0).length} · Success
              rate{" "}
              {usage.length
                ? Math.round((100 * success) / usage.length) + "%"
                : "—"}
            </p>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart
                data={keys.map((k: Data) => ({
                  name: k.label,
                  requests: usage.filter((r: Data) => r.key === k.id).length,
                  errors: usage.filter(
                    (r: Data) => r.key === k.id && r.outcome !== "success",
                  ).length,
                }))}
              >
                <XAxis dataKey="name" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="requests" fill="#00766b" />
                <Bar dataKey="errors" fill="#bd4856" />
              </BarChart>
            </ResponsiveContainer>
            {data.routes.map((r: Data) => (
              <p key={r.scope}>
                {r.scope} →{" "}
                {keys.find((k: Data) => k.id === r.key)?.label ||
                  "No active preference"}
              </p>
            ))}
            {usage.map((r: Data) => (
              <div className="panel" key={r.id}>
                {date(r.at)} · {r.task} · {r.model} ·{" "}
                {keys.find((k: Data) => k.id === r.key)?.label || "Deleted key"}{" "}
                · {r.outcome} · {r.latency} ms · retry {r.retry} · {r.tokens}{" "}
                tokens
              </div>
            ))}
          </>
        )}
        {tab === 5 && (
          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              act("configure", {
                data: {
                  ...config,
                  limit: Number(f.get("limit")),
                  formats: f.getAll("format"),
                },
              });
            }}
          >
            <label>
              Maximum upload (MB)
              <input
                type="number"
                min={0.1}
                max={4}
                step={0.1}
                name="limit"
                defaultValue={config.limit}
              />
            </label>
            {formats.map((t) => (
              <label className="row" key={t}>
                <input
                  type="checkbox"
                  name="format"
                  defaultChecked={config.formats.includes(t)}
                  value={t}
                />
                {t}
              </label>
            ))}
            <button className="primary">Save limits</button>
          </form>
        )}
        {[0, 6].includes(tab) &&
          data.audit.slice(0, tab ? 150 : 6).map((r: Data) => (
            <div className="panel" key={r.id}>
              {date(r.at)} · {r.action}
              <p>Actor {r.actor}</p>
            </div>
          ))}
      </main>
    </div>
  );
}
