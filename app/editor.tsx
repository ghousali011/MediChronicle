import { Data, date, Modal, api, useTask } from "./ui";
import { fields, kinds, formats } from "../lib/fields";
import { useState } from "react";
const choices: Data = {
  Status: ["Active", "Completed", "Stopped", "Unknown"],
  Source: ["Self", "Pharmacist", "Family", "Doctor", "Other"],
};
function local(v: string) {
  const d = new Date(v || Date.now());
  return isNaN(+d)
    ? ""
    : new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export default function Editor({
  item,
  close,
  done,
  profileId,
}: {
  item: Data;
  close: () => void;
  done: (id?: string) => Promise<void>;
  profileId: string;
}) {
  const [kind, choose] = useState(item.kind),
    [entry, update] = useState(item);
  const profile = kind === "Profile",
    review = entry.status === "unverified",
    data = review ? entry.extraction : entry.data || {};
  const { run, notice, busy } = useTask();
  return (
    <Modal
      close={() => {
        if (!busy) close();
      }}
    >
      <h2>
        {review ? "Review AI extraction" : (entry.id ? "Edit " : "Add ") + kind}
      </h2>
      <form
        key={kind + entry.status}
        className="stack mt-5"
        onSubmit={(ev) => {
          ev.preventDefault();
          const f = new FormData(ev.currentTarget);
          run(async () => {
            const file = f.get("file") as File | null;
            const result = await api(
              profile ? "profile" : entry.id ? "edit" : "create",
              {
                profileId: profile ? entry.id : profileId,
                id: entry.id,
                kind,
                date: profile
                  ? undefined
                  : new Date(String(f.get("date"))).toISOString(),
                data: Object.fromEntries(
                  fields[kind].map((k) => [k, f.get(k) ?? ""]),
                ),
                confirm: f.has("confirm"),
              },
              file?.size ? file : undefined,
            );
            if (result.status === "pending" && f.has("extract")) {
              update(result);
              update(await api("extract", { profileId, id: result.id }));
            } else await done(profile ? result.id : undefined);
          });
        }}
      >
        {notice}
        {review && (
          <div className="panel bg-amber-50">
            <strong>
              Unverified • Check every field against the original.
            </strong>
            <p>
              {data.Uncertainty || "Empty fields may be unreadable or missing."}
            </p>
            <details>
              <summary>Original transcription</summary>
              <p>{data.OCR}</p>
            </details>
            <button
              type="button"
              onClick={() =>
                run(() => api("file", { profileId, id: entry.id }))
              }
            >
              Download original
            </button>
          </div>
        )}
        {!profile && (
          <div className="grid2">
            {!entry.id && (
              <label>
                Record type
                <select value={kind} onChange={(e) => choose(e.target.value)}>
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Event date and time
              <input
                required
                type="datetime-local"
                name="date"
                defaultValue={local(data.Date) || local(entry.date)}
              />
            </label>
          </div>
        )}
        <div className="grid2">
          {fields[kind].map((k) => (
            <label key={k}>
              {k}
              {choices[k] ? (
                <select name={k} defaultValue={data[k] || ""}>
                  <option value="">Choose…</option>
                  {choices[k].map((v: string) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              ) : [
                  "Notes",
                  "Results",
                  "Medicines",
                  "Instructions",
                  "Advice",
                  "Symptoms",
                  "Family history",
                ].includes(k) ? (
                <textarea
                  name={k}
                  defaultValue={data[k]}
                  placeholder={
                    k === "Results"
                      ? "Test, value, unit, reference range, lab flag"
                      : k === "Medicines"
                        ? "One medicine per line, include dose and frequency"
                        : ""
                  }
                />
              ) : (
                <input
                  required={k === "Name" || k === "Medicine"}
                  type={
                    ["Birth date", "Follow-up"].includes(k) &&
                    (!data[k] || /^\d{4}-\d\d-\d\d$/.test(data[k]))
                      ? "date"
                      : "text"
                  }
                  name={k}
                  defaultValue={data[k]}
                />
              )}
            </label>
          ))}
        </div>
        {!profile && !entry.id && (
          <>
            <label>
              Attach original • up to 4 MB
              <input type="file" name="file" accept={formats.join(",")} />
            </label>
            {["Lab", "Prescription"].includes(kind) && (
              <label className="row">
                <input name="extract" type="checkbox" />
                Send attached file to Gemini for extraction and review
              </label>
            )}
          </>
        )}
        {(review || entry.status === "verified") && (
          <label className="row">
            <input type="checkbox" name="confirm" required />I checked these
            details against the original
          </label>
        )}
        {profile && entry.id && (
          <p>Saving profile changes revokes active shares for this person.</p>
        )}
        <button disabled={busy} className="primary">
          {review ? "Confirm and save" : "Save " + kind.toLowerCase()}
        </button>
      </form>
    </Modal>
  );
}
