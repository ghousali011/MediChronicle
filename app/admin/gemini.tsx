import { groqModel } from "../../lib/fields";
import { Fragment, useEffect, useState } from "react";
import {
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Route,
  Zap,
} from "lucide-react";
import { api, Data, date, useTask } from "../ui";
import { tasks } from "../../lib/fields";
import { failures } from "../../lib/gemini-status";

const names: Record<string, string> = {
  Question: "Chat",
  Prescription: "Prescriptions",
  Lab: "Lab reports",
  Summary: "Summary",
  Specialty: "Specialty",
};
const unique = (items: string[]) => [...new Set(items.filter(Boolean))];
const split = (s: string) =>
  unique(s.split(",").map((x) => x.trim().replace(/^models\//, "")));
function Toggle({
  on,
  label,
  disabled,
  change,
}: {
  on: boolean;
  label: string;
  disabled: boolean;
  change: () => void;
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={on}
      disabled={disabled}
      onClick={change}
    >
      <span />
    </button>
  );
}

export default function Gemini({
  data,
  load,
}: {
  data: Data;
  load: () => Promise<void>;
}) {
  const { keys, config, keyStats } = data;
  const { run, busy, set, notice } = useTask();
  const [secret, write] = useState(""),
    [visible, reveal] = useState(false),
    [label, rename] = useState("");
  const [found, list] = useState<string[]>([]),
    [expanded, expand] = useState(""),
    [editing, edit] = useState<Data>();
  const [model, select] = useState<string>(config.mapping.Prescription),
    [image, picture] = useState(true);
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  const groq = model === groqModel;
  const all = unique([
    ...config.models,
    ...(Object.values(config.mapping) as string[]),
    ...keys
      .flatMap((k: Data) => k.models)
      .filter((m: string) => m !== groqModel),
  ]);
  const available = (m: string) =>
    keys.filter(
      (k: Data) =>
        k.enabled &&
        k.models.includes(m) &&
        (!k.cooldown || Date.parse(k.cooldown) <= now),
    );
  const groqTarget = config.groqTarget ?? groqModel;
  const groqKeys = keys.filter((k: Data) => k.models.includes(groqModel));
  const eligible = available(groqModel).length;
  const blocked = tasks.filter(
    (t) =>
      !(eligible && ["Question", "Summary", "Specialty"].includes(t)) &&
      (!config.models.includes(config.mapping[t]) ||
        !available(config.mapping[t]).length),
  );
  const active = keys.filter((k: Data) => k.enabled).length;
  const target = editing ? { id: editing.id } : { key: secret.trim() };
  function save(action: string, body: Data, message = "Settings saved") {
    run(async () => {
      await api(action, body);
      await load();
      set(message);
    });
  }
  function reset() {
    write("");
    reveal(false);
    rename("");
    edit(undefined);
    list([]);
    select(config.mapping.Prescription);
    set("");
  }
  function route(m: string, targets: string[]) {
    const mapping = { ...config.mapping };
    for (const t of targets) mapping[t] = m;
    save(
      "configure",
      { data: { ...config, models: unique([...config.models, m]), mapping } },
      "Routing saved",
    );
  }
  function open(k: Data) {
    reset();
    edit(k);
    rename(k.label);
    select(k.models[0] || config.mapping.Prescription);
    window.scrollTo(0, 0);
  }
  return (
    <div className="stack gemini">
      {notice}
      <form
        className="panel stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (!editing && secret.trim().startsWith("gsk_") !== groq)
              throw Error("Choose the provider matching your API key.");
            const models = editing ? editing.models : split(model);
            if (
              editing &&
              model.trim() &&
              !models.includes(model.trim().replace(/^models\//, "")) &&
              !confirm(
                "The model in the test field is not checked. Save only the checked permissions?",
              )
            )
              return;
            if (!models.length) throw Error("Choose at least one model.");
            await api(editing ? "updateKey" : "addKey", {
              ...target,
              label,
              models,
              enabled: true,
            });
            reset();
            await load();
            set(
              "Key enabled. Check the routing table below for unassigned tasks.",
            );
          });
        }}
      >
        <div className="row">
          <KeyRound className="icon" />
          <div>
            <h3>{editing ? "Edit key permissions" : "Add an API key"}</h3>
            <small>
              Enabled Groq keys receive selected health data when Gemini chat or
              summaries fail. Files stay on Gemini.
            </small>
          </div>
        </div>
        <div className="grid2">
          <label>
            Account label
            <input
              required
              maxLength={80}
              placeholder="e.g. Clinic workspace"
              value={label}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <label>
            Provider
            <select
              disabled={!!editing}
              value={groq ? "groq" : "gemini"}
              onChange={(e) => {
                write("");
                list([]);
                select(
                  e.target.value === "groq"
                    ? groqModel
                    : config.mapping.Prescription,
                );
              }}
            >
              <option value="gemini">Google Gemini</option>
              <option value="groq">Groq • text fallback</option>
            </select>
          </label>
          <label>
            Model ID
            <input
              readOnly={groq}
              required={!editing}
              list="available-models"
              placeholder="Choose or type a Gemini model"
              value={groq ? groqTarget : model}
              onChange={(e) => select(e.target.value)}
            />
          </label>
          <datalist id="available-models">
            {unique([...found, ...all]).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <label>
            Connection test
            <select
              disabled={groq}
              value={!groq && image ? "image" : "chat"}
              onChange={(e) => picture(e.target.value === "image")}
            >
              <option value="image">Image + JSON</option>
              <option value="chat">Chat + JSON</option>
            </select>
          </label>
        </div>
        {editing && groq ? (
          <small>Groq fallback • {groqTarget}</small>
        ) : editing ? (
          <div className="stack">
            <div className="spread">
              <strong>Allowed models • ••••{editing.suffix}</strong>
              <button
                type="button"
                disabled={!model.trim()}
                onClick={() => edit({ ...editing, models: split(model) })}
              >
                Use only selected model
              </button>
              <button
                type="button"
                disabled={!model.trim()}
                onClick={() =>
                  edit({
                    ...editing,
                    models: unique([...editing.models, ...split(model)]),
                  })
                }
              >
                Allow selected model
              </button>
            </div>
            <div className="row">
              {unique([...all, ...editing.models]).map((m) => (
                <label className="row" key={m}>
                  <input
                    type="checkbox"
                    checked={editing.models.includes(m)}
                    onChange={(e) =>
                      edit({
                        ...editing,
                        models: e.target.checked
                          ? [...editing.models, m]
                          : editing.models.filter((x: string) => x !== m),
                      })
                    }
                  />
                  {m}
                </label>
              ))}
            </div>
          </div>
        ) : (
          <label>
            API key value
            <div className="key-input">
              <input
                required
                type={visible ? "text" : "password"}
                minLength={20}
                maxLength={250}
                autoComplete="off"
                value={secret}
                onChange={(e) => {
                  write(e.target.value);
                  list([]);
                }}
                placeholder={
                  groq
                    ? "Paste your Groq key (gsk_…)"
                    : "Paste your Google AI Studio key"
                }
              />
              <button
                type="button"
                aria-label={visible ? "Hide key" : "Show key"}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
        )}
        {found.length > 0 && (
          <label>
            Models listed by Google
            <select
              value={found.includes(model) ? model : ""}
              onChange={(e) => select(e.target.value)}
            >
              <option disabled value="">
                Select a model to test
              </option>
              {found.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        )}
        <small>
          Saving and enabling make no provider requests. Test connection is
          optional and uses quota for the selected model.
        </small>
        <div className="spread">
          <button
            type="button"
            disabled={groq || busy || (!editing && !secret.trim())}
            onClick={() =>
              run(async () => {
                const result = await api("discoverModels", target);
                list(result.models);
                if (!result.models.includes(model)) select(result.models[0]);
                set("Choose a listed model and test generation.");
              })
            }
          >
            <RefreshCw size={15} />
            Load models
          </button>
          <div className="row">
            {editing && (
              <button type="button" onClick={reset}>
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={busy || !model || (!editing && !secret.trim())}
              onClick={() =>
                run(async () => {
                  const result = await api("testKey", {
                    ...target,
                    model,
                    image: !groq && image,
                  });
                  set(result.message);
                })
              }
            >
              <Zap size={15} />
              Test connection
            </button>
            <button className="primary" disabled={busy}>
              <Plus size={16} />
              {editing ? "Save and enable" : "Add and enable"}
            </button>
          </div>
        </div>
      </form>
      <section className="panel stack">
        <div className="spread">
          <h3>AI provider keys</h3>
          <span className="badge">
            {active} enabled · {keys.length} total
          </span>
          <button disabled={busy} onClick={() => run(load)}>
            Refresh
          </button>
        </div>
        {!keys.length ? (
          <p>Add your first key above to start routing requests.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Account",
                    "Masked key",
                    "Enabled",
                    "Requests",
                    "Status",
                    "Actions",
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {keys.map((k: Data) => {
                  const stats = keyStats.filter((s: Data) => s.key === k.id);
                  const ok =
                    stats.find((s: Data) => s.outcome === "success")?._count ??
                    0;
                  const bad =
                    stats.reduce((n: number, s: Data) => n + s._count, 0) - ok;
                  const cooling = Date.parse(k.cooldown) > now;
                  const status = !k.enabled
                    ? "Disabled"
                    : cooling
                      ? "Cooling down"
                      : k.error
                        ? "Last error"
                        : !k.models.some(
                              (m: string) =>
                                m === groqModel || config.models.includes(m),
                            )
                          ? "Models off"
                          : "Enabled";
                  return (
                    <Fragment key={k.id}>
                      <tr>
                        <td>
                          <button
                            className="key-label"
                            aria-expanded={expanded === k.id}
                            onClick={() =>
                              expand(expanded === k.id ? "" : k.id)
                            }
                          >
                            <ChevronRight size={16} />
                            {k.label}
                          </button>
                          <small>
                            {k.models.includes(groqModel)
                              ? "Groq fallback"
                              : "Gemini • " + k.models.length + " allowed"}
                          </small>
                        </td>
                        <td>••••{k.suffix}</td>
                        <td>
                          <Toggle
                            label={"Enable " + k.label}
                            on={k.enabled}
                            disabled={busy}
                            change={() =>
                              save("updateKey", {
                                id: k.id,
                                enabled: !k.enabled,
                                models: k.models,
                              })
                            }
                          />
                        </td>
                        <td>
                          <strong>{ok} OK</strong>
                          <br />
                          <span className="danger">{bad} failed</span>
                        </td>
                        <td>
                          <span
                            className={
                              status === "Enabled" ? "badge" : "badge warn"
                            }
                          >
                            {status}
                          </span>
                          <small>
                            {cooling
                              ? Math.ceil(
                                  (Date.parse(k.cooldown) - now) / 1000,
                                ) + "s remaining"
                              : k.error}
                          </small>
                        </td>
                        <td>
                          <div className="row">
                            <button disabled={busy} onClick={() => open(k)}>
                              Edit / test
                            </button>
                            <button
                              disabled={busy}
                              className="danger"
                              onClick={() => {
                                if (confirm("Remove " + k.label + "?")) {
                                  if (editing?.id === k.id) reset();
                                  save("deleteKey", { id: k.id });
                                }
                              }}
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expanded === k.id && (
                        <tr>
                          <td colSpan={6}>
                            <strong>Allowed models</strong>{" "}
                            {k.models.includes(groqModel)
                              ? groqTarget
                              : k.models.join(", ") || "None"}
                            <p>
                              Last successful request •{" "}
                              {k.success ? date(k.success) : "None yet"}
                            </p>
                            {k.error && (
                              <p className="danger">
                                {k.models.includes(groqModel)
                                  ? "Groq • " + k.error
                                  : failures[k.error] || k.error}
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel stack">
        <div className="row">
          <Route className="icon" />
          <h3>Model routing</h3>
        </div>
        <form
          key={groqTarget}
          className="stack line"
          onSubmit={(e) => {
            e.preventDefault();
            const value = String(
              new FormData(e.currentTarget).get("target"),
            ).trim();
            save(
              "configure",
              { data: { ...config, groqTarget: value } },
              "Groq model saved. No request was sent.",
            );
          }}
        >
          <h3>Groq text fallback</h3>
          <p>
            {eligible} ready · {groqKeys.filter((k: Data) => !k.enabled).length}{" "}
            disabled ·{" "}
            {groqKeys.filter((k: Data) => k.enabled).length - eligible} cooling
            down
          </p>
          <label>
            Groq model ID
            <input
              name="target"
              required
              maxLength={128}
              defaultValue={groqTarget}
            />
          </label>
          <small>
            Use a chat model ID from your Groq account that supports JSON
            responses. This setting applies to all Groq keys. Save before
            testing. The test uses synthetic data and consumes quota.
          </small>
          <div className="row">
            <button disabled={busy}>Save Groq model</button>
            <button
              type="button"
              disabled={busy || !eligible}
              onClick={() =>
                run(async () => {
                  window.scrollTo(0, 0);
                  try {
                    const result = await api("testChat", { provider: "groq" });
                    set(result.message);
                  } finally {
                    await load();
                  }
                })
              }
            >
              Test Groq route
            </button>
          </div>
        </form>
        <label>
          Document structuring and repair
          <select
            disabled={busy}
            value={config.documentModel || ""}
            onChange={(e) =>
              save(
                "configure",
                { data: { ...config, documentModel: e.target.value } },
                "Document routing saved",
              )
            }
          >
            <option value="">Use the document’s Gemini model</option>
            {config.models.map((m: string) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <p>
          Lab and Prescription select the image reader. The second model
          receives transcription text only. Groq fallback requires patient
          opt-in.
        </p>
        <p>
          Choose one model per task. Changes save immediately, even during
          cooldown. Requests need an eligible key to run.
        </p>
        <div className="spread line">
          <div>
            <strong>Chat · {config.mapping.Question}</strong>
            <p>
              {!config.models.includes(config.mapping.Question)
                ? "Gemini model disabled"
                : available(config.mapping.Question).length +
                  " eligible keys"}{" "}
              · Groq fallback · {eligible} ready · Test uses synthetic history
              and consumes quota.
            </p>
          </div>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                window.scrollTo(0, 0);
                try {
                  const r = await api("testChat");
                  set(r.message);
                } finally {
                  await load();
                }
              })
            }
          >
            Test chat route
          </button>
        </div>
        {blocked.length > 0 && (
          <div className="notice">
            Gemini routes needing attention •{" "}
            {blocked.map((t) => names[t]).join(", ")}. Enable a matching key or
            choose another model.
          </div>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Enabled</th>
                {tasks.map((t) => (
                  <th key={t}>{names[t]}</th>
                ))}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {all.map((m) => {
                const on = config.models.includes(m),
                  count = available(m).length;
                return (
                  <tr key={m}>
                    <td>
                      <strong>{m}</strong>
                      <small className={count ? "" : "danger"}>
                        {count} eligible {count === 1 ? "key" : "keys"}
                      </small>
                    </td>
                    <td>
                      <Toggle
                        label={"Enable " + m}
                        on={on}
                        disabled={busy}
                        change={() => {
                          if (
                            on &&
                            tasks.some((t) => config.mapping[t] === m) &&
                            !confirm(
                              "This will pause tasks assigned to " +
                                m +
                                ". Continue?",
                            )
                          )
                            return;
                          save("configure", {
                            data: {
                              ...config,
                              models: on
                                ? config.models.filter((x: string) => x !== m)
                                : [...config.models, m],
                            },
                          });
                        }}
                      />
                    </td>
                    {tasks.map((t) => (
                      <td key={t}>
                        <input
                          type="radio"
                          name={t}
                          aria-label={names[t] + " on " + m}
                          disabled={busy}
                          checked={config.mapping[t] === m}
                          onChange={() => route(m, [t])}
                        />
                      </td>
                    ))}
                    <td>
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Enable " +
                                m +
                                " and assign all five tasks to it?",
                            )
                          )
                            route(m, tasks);
                        }}
                      >
                        Use for all
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
