import { useState, useEffect } from "react";
import QRCode from "qrcode";
import { api, date, Data, useTask } from "./ui";

export function Security({ admin = false }: { admin?: boolean }) {
  const [state, save] = useState<Data>(),
    [setup, enroll] = useState<Data>();
  const { run, notice, busy, set } = useTask();
  async function load() {
    save(await api("security"));
  }
  useEffect(() => {
    run(load);
  }, []);
  function change(action: string, body: Data) {
    run(async () => {
      const result = await api(action, body);
      if (result.uri) {
        enroll({
          ticket: result.ticket,
          image: await QRCode.toDataURL(result.uri),
        });
        return;
      }
      enroll(undefined);
      await load();
      set("Security settings updated");
    });
  }
  if (!state) return notice;
  return (
    <section className="stack">
      {admin ? (
        <form
          key={String(state.mfa)}
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            change(
              state.mfa
                ? "disableFactor"
                : setup
                  ? "enableFactor"
                  : "beginFactor",
              {
                password: f.get("password"),
                ticket: setup?.ticket,
                code: f.get("code"),
              },
            );
          }}
        >
          <h3>Administrator MFA</h3>
          <p>
            Password and email code required. Authenticator app{" "}
            {state.mfa ? "enabled" : "optional"}.
          </p>
          <label>
            Current password
            <input
              name="password"
              autoComplete="current-password"
              type="password"
              required
            />
          </label>
          {setup && (
            <>
              <img
                alt="Scan privately with your authenticator app"
                src={setup.image}
              />
              <small>
                Scan with your authenticator within five minutes. Keep a secure
                backup of the authenticator. Enabling it signs out all other
                sessions.
              </small>
            </>
          )}
          {(state.mfa || setup) && (
            <label>
              Authenticator code
              <input
                required
                pattern="[0-9]{6}"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
              />
            </label>
          )}
          <button className="primary" disabled={busy}>
            {state.mfa
              ? "Disable authenticator"
              : setup
                ? "Confirm enrollment"
                : "Set up authenticator"}
          </button>
          {setup && (
            <button type="button" onClick={() => enroll(undefined)}>
              Cancel
            </button>
          )}
        </form>
      ) : (
        <div className="panel stack">
          <h3>AI permissions · All profiles</h3>
          <small>
            Turning off processing blocks new requests. Previous results remain
            in your history. Shared AI controls existing and future links.
          </small>
          {Object.entries({
            chat: "Patient chat and summaries",
            document: "Document extraction",
            sharedAI: "AI on shared links",
          }).map(([key, label]) => (
            <label key={key} className="row">
              <input
                type="checkbox"
                disabled={busy}
                checked={state.permissions[key]}
                onChange={(e) =>
                  change("permissions", {
                    ...state.permissions,
                    [key]: e.target.checked,
                  })
                }
              />
              {label}
            </label>
          ))}
          <details>
            <summary>Recent permission changes</summary>
            {state.history.map((h: Data) => (
              <p key={h.id}>
                {date(h.at)} · {h.action}
              </p>
            ))}
          </details>
        </div>
      )}
      {notice}
      <div className="panel stack">
        <div className="spread">
          <h3>Signed-in sessions</h3>
          <button onClick={() => run(load)}>Refresh</button>
        </div>
        {state.sessions.map((s: Data) => (
          <div className="spread" key={s.id}>
            <span>
              {s.current ? "This session" : "Session " + s.id.slice(0, 6)} ·
              Expires {date(s.expires)}
            </span>
            {!s.current && (
              <button
                disabled={busy}
                onClick={() => change("endSession", { id: s.id })}
              >
                Sign out
              </button>
            )}
          </div>
        ))}
        {state.sessions.length > 1 && (
          <button
            disabled={busy}
            onClick={() => change("endSession", { all: true })}
          >
            Sign out all other sessions
          </button>
        )}
      </div>
    </section>
  );
}
