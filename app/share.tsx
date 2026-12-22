import { api, Data, date, useTask } from "./ui";
import { useState } from "react";
import { kinds, scopes } from "../lib/fields";
import QRCode from "qrcode";
export default function Sharing({
  records,
  shares,
  profileId,
  reload,
}: {
  records: Data[];
  shares: Data[];
  profileId: string;
  reload: () => Promise<void>;
}) {
  const [qr, show] = useState<Data>(),
    [minutes, duration] = useState("60");
  const { run, notice, busy } = useTask();
  return (
    <div className="grid2">
      <form
        className="panel stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const permissions = f.getAll("scope");
          if (
            !confirm(
              "Share " +
                (f.getAll("record").length + f.getAll("memory").length) +
                " records for " +
                (f.get("custom") || minutes) +
                " minutes? Anyone with the link can read them. Additional permissions include " +
                (permissions.join(", ") || "none") +
                ".",
            )
          )
            return;
          run(async () => {
            const r = await api("share", {
              profileId,
              ids: [...f.getAll("record"), ...f.getAll("memory")],
              includeMemories: f.has("memory"),
              scope: f.getAll("scope"),
              minutes: Number(f.get("custom") || minutes),
            });
            show({
              ...r,
              image: await QRCode.toDataURL(r.url, { width: 300 }),
            });
            await reload();
          });
        }}
      >
        <h3>Select information</h3>
        <div className="row">
          {[true, false].map((checked) => (
            <button
              key={String(checked)}
              type="button"
              onClick={(e) => {
                e.currentTarget.form
                  ?.querySelectorAll<HTMLInputElement>("input[type=checkbox]")
                  .forEach((box) => {
                    if (
                      !checked ||
                      (box.name !== "memory" && box.value !== "Handover")
                    )
                      box.checked = checked;
                  });
                show(undefined);
              }}
            >
              {checked ? "Select all" : "Unselect all"}
            </button>
          ))}
        </div>
        <small>
          Select all includes original files, contact details, AI permissions
          and all records except personal memories. Handover requires separate
          consent. Only generating a link grants access. Changing selections
          does not revoke existing links.
        </small>
        <p>
          Anyone with the link can read selected records, including notes and
          names inside them. Review the contents before sharing.
        </p>
        {scopes.map((s, i) => (
          <label className="row" key={s}>
            <input type="checkbox" name="scope" value={s} />
            {
              [
                "Personal and contact details",
                "Health profile except allergies",
                "Profile allergies",
                "Allow original downloads",
                "Allow Gemini and Groq fallback for questions",
                "Allow Gemini and Groq fallback for summaries",
                "Allow clinical handover and printing. Saved copies can outlast the link. AI drafting also requires summaries.",
              ][i]
            }
          </label>
        ))}
        <h3>Records</h3>
        {records.some((e) => e.kind === "Memory") && (
          <details>
            <summary>Optional personal memories</summary>
            <p>
              Select notes individually to share with the doctor and permitted
              AI features. Chat transcripts stay private.
            </p>
            {records
              .filter((e) => e.kind === "Memory")
              .map((e) => (
                <label className="row mt-2" key={e.id}>
                  <input type="checkbox" name="memory" value={e.id} />
                  {date(e.date)} ·{" "}
                  {Object.values(e.data).filter(Boolean).join(" · ")}
                </label>
              ))}
          </details>
        )}
        {kinds
          .filter((k) => k !== "Memory")
          .map((k) => {
            const entries = records.filter((e) => e.kind === k);
            return entries.length ? (
              <details open key={k}>
                <summary>
                  {k} ({entries.length})
                </summary>
                {entries.map((e) => (
                  <label className="row mt-2" key={e.id}>
                    <input type="checkbox" name="record" value={e.id} />
                    {date(e.date)} ·{" "}
                    {String(Object.values(e.data).find(Boolean)).slice(0, 60)}
                  </label>
                ))}
              </details>
            ) : null;
          })}
        <label>
          Expires after
          <select value={minutes} onChange={(e) => duration(e.target.value)}>
            <option value="15">15 minutes</option>
            <option value="60">1 hour</option>
            <option value="1440">24 hours</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        {minutes === "custom" && (
          <label>
            Minutes (up to 7 days)
            <input required name="custom" type="number" min={1} max={10080} />
          </label>
        )}
        {notice}
        <button disabled={busy} className="primary">
          Generate QR code
        </button>
      </form>
      <div className="stack">
        {qr && (
          <div className="panel stack">
            <h3>Scan to open history</h3>
            <img src={qr.image} alt="Temporary medical history QR code" />
            <p>Expires {date(qr.expires)}</p>
            <button
              onClick={() => run(() => navigator.clipboard.writeText(qr.url))}
            >
              Copy secure link
            </button>
            <button onClick={() => show(undefined)}>Hide code</button>
          </div>
        )}
        <div className="spread">
          <h3>Sharing history</h3>
          {shares.some(
            (s: Data) => !s.revoked && Date.parse(s.expires) > Date.now(),
          ) && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (confirm("Revoke every active link for this profile?"))
                  run(async () => {
                    await api("revokeAll", { profileId });
                    show(undefined);
                    await reload();
                  });
              }}
            >
              Revoke all links
            </button>
          )}
        </div>
        {!shares.length && <p>No links created yet.</p>}
        {shares.map((s) => (
          <div className="panel stack" key={s.id}>
            <strong>
              {s.revoked
                ? "Revoked"
                : +new Date(s.expires) <= Date.now()
                  ? "Expired"
                  : "Active"}{" "}
              · {s.versions.length} records
            </strong>
            <p>{s.scope.join(" · ")}</p>
            <small>
              {date(s.created)} – {date(s.expires)}
            </small>
            <details>
              <summary>Access log ({s.accesses.length})</summary>
              {s.accesses.map((a: Data) => (
                <p key={a.id}>
                  {date(a.at)} · {a.action}
                </p>
              ))}
            </details>
            {!s.revoked && Date.parse(s.expires) > Date.now() + 300000 && (
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    await api("shortenShare", {
                      id: s.id,
                      profileId,
                      minutes: 5,
                    });
                    show(undefined);
                    await reload();
                  })
                }
              >
                Expire in 5 minutes
              </button>
            )}
            {!s.revoked && +new Date(s.expires) > Date.now() && (
              <button
                className="danger"
                onClick={() =>
                  run(async () => {
                    await api("revoke", { profileId, id: s.id });
                    show(undefined);
                    await reload();
                  })
                }
              >
                Revoke access
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
