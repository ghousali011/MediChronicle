import { ItemEditor, VisitSelect, additions } from "./structured";
import { Data, Details, Modal, api, useTask } from "./ui";
import { fields, kinds } from "../lib/fields";
import { useState, useEffect } from "react";
const choices: Data = {
  "Reaction severity": ["Unknown", "Mild", "Moderate", "Severe"],
  Certainty: [
    "Unknown",
    "Suspected",
    "Patient reported",
    "Clinician documented",
  ],
  Category: [
    "Symptom",
    "Medication experience",
    "Lifestyle",
    "Preference",
    "Personal note",
  ],
  Outcome: ["Ongoing", "Improving", "Unchanged", "Worse", "Recovered"],
  Status: ["Active", "Completed", "Stopped", "Unknown"],
  Source: ["Self", "Pharmacist", "Family", "Doctor", "Other"],
};
function local(v: string) {
  if (!v) return "";
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v)) return v;
  if (/^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v))) return v + "T00:00";
  const d = new Date(v);
  return isNaN(+d)
    ? ""
    : new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
type UploadPolicy = { formats: string[]; limit: number };
function uploadLabel({ formats, limit }: UploadPolicy) {
  return formats.length
    ? formats.map((f) => f.split("/")[1].toUpperCase()).join(", ") +
        " · up to " +
        limit +
        " MB"
    : "Uploads currently disabled";
}
export default function Editor({
  upload,
  visits,
  item,
  close,
  done,
  profileId,
}: {
  item: Data;
  close: () => void;
  done: (id?: string) => Promise<void>;
  profileId: string;
  upload: UploadPolicy;
  visits: Data[];
}) {
  const [rows, update] = useState([0]);
  const [kind, choose] = useState<string>(item.kind);
  const entry = item;
  const [manual, setManual] = useState(false);
  const profile = kind === "Profile",
    review = entry.status === "unverified",
    data = review ? entry.extraction : entry.data || {};
  const { run, notice, busy } = useTask();
  if (!entry.id && !manual && ["Lab", "Prescription"].includes(kind)) {
    return (
      <DocumentUpload
        visits={visits}
        upload={upload}
        kind={kind}
        profileId={profileId}
        close={close}
        done={done}
        manual={() => setManual(true)}
      />
    );
  }
  return (
    <Modal
      close={() => {
        if (!busy) close();
      }}
    >
      <h2>
        {review ? "Review AI extraction" : (entry.id ? "Edit " : "Add ") + kind}
      </h2>
      <div className={review ? "documentReview" : ""}>
        {review && (
          <div className="originalPane">
            <details open>
              <summary>Original transcription</summary>
              <p style={{ whiteSpace: "pre-wrap" }}>{data.OCR}</p>
            </details>
            <button
              type="button"
              onClick={() =>
                run(() =>
                  api("file", {
                    profileId,
                    id: entry.id,
                    version: entry.version,
                  }),
                )
              }
            >
              Download original
            </button>
          </div>
        )}
        <form
          key={kind + entry.status}
          className="stack mt-5"
          onSubmit={(ev) => {
            ev.preventDefault();
            const f = new FormData(ev.currentTarget);
            run(async () => {
              if (kind === "Taken" && !entry.id && rows.length > 1) {
                await api("logMedicines", {
                  profileId,
                  localTime: f.get("date"),
                  date: new Date(String(f.get("date"))).toISOString(),
                  items: rows.map((_, i) =>
                    Object.fromEntries(
                      fields.Taken.map((k) => [k, f.getAll(k)[i]]),
                    ),
                  ),
                });
                await done();
                return;
              }
              const file = f.get("file") as File | null;
              const result = await api(
                entry.chatSource
                  ? "reviewMemory"
                  : profile
                    ? "profile"
                    : entry.id
                      ? "edit"
                      : "create",
                {
                  profileId: profile ? entry.id : profileId,
                  id: entry.id,
                  ...(entry.reviewProof
                    ? {
                        reviewProof: entry.reviewProof,
                        extraction: entry.extraction,
                      }
                    : {}),
                  ...additions(f),
                  source: entry.chatSource,
                  version: entry.version,
                  kind,
                  localTime: f.get("date"),
                  date: profile
                    ? undefined
                    : new Date(String(f.get("date"))).toISOString(),
                  data: Object.fromEntries(
                    [...fields[kind], "Medicine use", "Follow-up status"].map(
                      (k) => [
                        k,
                        k === "Follow-up status" &&
                        data["Follow-up"] === f.get("Follow-up")
                          ? data[k] || ""
                          : (f.get(k) ?? ""),
                      ],
                    ),
                  ),
                  confirm: f.has("confirm"),
                },
                file?.size ? file : undefined,
              );
              await done(profile ? result.id : undefined);
            });
          }}
        >
          {notice}
          {entry.chatSource && (
            <div className="notice">
              <strong>
                {entry.id
                  ? "Update this existing memory"
                  : "Review a private suggestion"}
              </strong>
              <p>{entry.quote}</p>
              <small>
                Check every field. Remove anything incorrect or unrelated.{" "}
                {entry.id
                  ? "Saving replaces this note and removes its previous version from existing shares."
                  : ""}
              </small>
            </div>
          )}
          {kind === "Memory" && (
            <p>
              Review your note before saving. Include only what you want the
              assistant to remember. Severity is optional (0–10). Set a
              follow-up date for a dashboard reminder. This note stays until
              deleted, even if you delete the chat.
            </p>
          )}
          {review && (
            <div className="panel bg-amber-50">
              {entry.reviewProof && (
                <details>
                  <summary>Previously saved details</summary>
                  <Details data={entry.data} />
                  {entry.items?.map((item: Data, i: number) => (
                    <Details key={i} data={item} />
                  ))}
                </details>
              )}
              <p>{data.Review}</p>
              <strong>
                Unverified • Check every field against the original.
              </strong>
              <p>
                {data.Uncertainty ||
                  "Empty fields may be unreadable or missing."}
              </p>
            </div>
          )}
          {!profile && (
            <div className="grid2">
              {!entry.id && !entry.chatSource && (
                <label>
                  Record type
                  <select
                    value={kind}
                    onChange={(e) => {
                      setManual(false);
                      choose(e.target.value);
                    }}
                  >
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
                  defaultValue={
                    local(data.Date) ||
                    local(entry.date) ||
                    local(new Date().toISOString())
                  }
                />
              </label>
            </div>
          )}
          {kind === "Taken" && !entry.id ? (
            <>
              <p>
                Log medicines you took together, including those taken without a
                prescription. Each is saved separately for the same date.
              </p>
              {rows.map((id, i) => (
                <section key={id} className="panel stack">
                  <div className="spread">
                    <h3>Medicine {i + 1}</h3>
                    {rows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => update(rows.filter((r) => r !== id))}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <RecordFields kind={kind} data={{}} />
                </section>
              ))}
              <button
                type="button"
                disabled={rows.length >= 50}
                onClick={() => update([...rows, Math.max(...rows) + 1])}
              >
                + Add another medicine
              </button>
            </>
          ) : (
            <RecordFields kind={kind} data={data} />
          )}
          <ItemEditor
            kind={kind}
            data={data}
            existing={review ? undefined : entry.items}
          />
          {rows.length === 1 && (
            <VisitSelect visits={visits} kind={kind} entry={entry} />
          )}
          {!profile &&
            !entry.id &&
            !manual &&
            !entry.chatSource &&
            (kind !== "Taken" || rows.length === 1) && (
              <label>
                Attach original · {uploadLabel(upload)}
                <input
                  type="file"
                  disabled={!upload.formats.length}
                  name="file"
                  accept={upload.formats.join(",")}
                />
              </label>
            )}
          {(review || entry.status === "verified") && (
            <label className="row">
              <input type="checkbox" name="confirm" required />
              {entry.reviewProof
                ? "I understand that this replaces previous corrections and medicine use. "
                : ""}
              I checked these details against the original
            </label>
          )}
          {profile && entry.id && (
            <p>Saving profile changes revokes active shares for this person.</p>
          )}
          <button disabled={busy} className="primary">
            {review
              ? "Confirm and save"
              : kind === "Taken"
                ? "Save medicines"
                : "Save " + kind.toLowerCase()}
          </button>
        </form>
      </div>
    </Modal>
  );
}

function RecordFields({ kind, data }: { kind: string; data: Data }) {
  return (
    <div className="grid2">
      {fields[kind]
        .filter(
          (k) =>
            !(
              (kind === "Lab" && k === "Results") ||
              (kind === "Prescription" && k === "Medicines")
            ),
        )
        .map((k) => (
          <label key={k}>
            {k === "Severity" ? "Severity (0–10)" : k}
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
                required={kind === "Memory" && k === "Notes"}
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
                required={
                  k === "Name" || (k === "Medicine" && kind !== "Memory")
                }
                type={
                  [
                    "Birth date",
                    "Follow-up",
                    "Onset",
                    "Resolved on",
                    "Collection date",
                    "Report date",
                  ].includes(k) &&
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
  );
}

function DocumentUpload({
  upload,
  visits,
  kind,
  profileId,
  close,
  done,
  manual,
}: {
  kind: string;
  profileId: string;
  upload: UploadPolicy;
  visits: Data[];
  close: () => void;
  done: () => Promise<void>;
  manual: () => void;
}) {
  const [groq, allowGroq] = useState(false);
  const [fileOnly, setFileOnly] = useState(false);
  const [authorized, authorize] = useState(false);
  type Job = { file: File; readyOnly?: boolean; draft?: Data; error?: string };
  const [jobs, update] = useState<Job[]>([]);
  const [hidden, minimize] = useState(false);
  const [compress, optimize] = useState(false);
  const [rotation, rotate] = useState(0);
  const [problem, warn] = useState("");
  const { busy, notice, run } = useTask();
  const title = kind === "Lab" ? "lab report" : "prescription";
  const current = jobs[0];
  const file = current?.file,
    draft = current?.draft;
  const [image, preview] = useState("");
  useEffect(() => {
    rotate(0);
    if (!file) {
      preview("");
      return;
    }
    const url = URL.createObjectURL(file);
    preview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    if (!file) return;
    const warnLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warnLeave);
    return () => window.removeEventListener("beforeunload", warnLeave);
  }, [file]);
  const pending = jobs.find((j) => !j.readyOnly && !j.draft && !j.error);
  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    async function processFile() {
      const job = pending!;
      let prepared = job.file;
      try {
        prepared =
          compress && job.file.type.startsWith("image/")
            ? await photo(job.file)
            : job.file;
        if (cancelled) return;
        if (prepared.size > upload.limit * 1000000)
          throw Error("File exceeds the upload limit.");
        if (fileOnly) {
          update((list) =>
            list.map((j) =>
              j === job ? { file: prepared, readyOnly: true } : j,
            ),
          );
          return;
        }
        const result = await api(
          "previewDocument",
          {
            profileId,
            kind,
            aiConsent: "document-v1",
            groqConsent: groq ? "document-text-v1" : undefined,
          },
          prepared,
        );
        if (!cancelled)
          update((list) =>
            list.map((j) =>
              j === job ? { file: prepared, draft: result } : j,
            ),
          );
      } catch (error) {
        if (!cancelled)
          update((list) =>
            list.map((j) =>
              j === job
                ? {
                    ...job,
                    file: prepared,
                    error:
                      error instanceof Error
                        ? error.message
                        : "Extraction failed",
                  }
                : j,
            ),
          );
      }
    }
    void processFile();
    return () => {
      cancelled = true;
    };
  }, [pending, compress, profileId, kind, upload.limit, groq, fileOnly]);
  function enqueue(input: HTMLInputElement) {
    const files = Array.from(input.files || []);
    input.value = "";
    if (files.length > 8) {
      warn("Choose up to eight documents at once.");
      return;
    }
    warn("");
    update(files.map((file) => ({ file })));
  }
  async function advance() {
    if (jobs.length === 1) await done();
    else {
      update((list) => list.slice(1));
      document.querySelector("dialog[open]")?.scrollTo(0, 0);
    }
  }
  function discard() {
    if (
      !busy &&
      (!file ||
        confirm(
          "Discard all remaining drafts? Files already sent may still finish processing.",
        ))
    )
      close();
  }
  const status =
    jobs.filter((j) => j.draft || j.readyOnly).length +
    " ready · " +
    jobs.filter((j) => j.error).length +
    " failed · " +
    jobs.length +
    " remaining";
  const data = draft?.manual ? {} : draft?.extraction;
  const date = local(data?.Date);
  return (
    <>
      {hidden && (
        <button className="primary" onClick={() => minimize(false)}>
          Review uploads · {status}
        </button>
      )}
      <Modal hidden={hidden} close={discard}>
        <h2>Upload {title}</h2>
        <div className="stack mt-5">
          {!file && (
            <div className="row">
              <button
                type="button"
                className={!fileOnly ? "primary" : ""}
                aria-pressed={!fileOnly}
                onClick={() => setFileOnly(false)}
              >
                Extract with AI
              </button>
              <button
                type="button"
                className={fileOnly ? "primary" : ""}
                aria-pressed={fileOnly}
                onClick={() => setFileOnly(true)}
              >
                Add without extraction
              </button>
            </div>
          )}
          <p>
            {fileOnly
              ? "Save a private image or PDF with the upload date. No AI or details required. You can extract it later."
              : "Selecting a file sends it to Gemini for extraction. Review the details before adding it to your history."}
          </p>
          {!file && !fileOnly && (
            <>
              <label className="row">
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) => authorize(e.target.checked)}
                />
                I agree to send these documents, including any personal details,
                to Gemini for extraction.
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={groq}
                  onChange={(e) => allowGroq(e.target.checked)}
                />
                Optional · Allow Groq to structure transcription text, including
                personal details, if Gemini fails.
              </label>
              <button type="button" onClick={manual}>
                Enter manually without AI
              </button>
            </>
          )}
          {!file && (
            <>
              {upload.formats.includes("image/jpeg") && (
                <label className="row">
                  <input
                    type="checkbox"
                    checked={compress}
                    onChange={(e) => optimize(e.target.checked)}
                  />
                  Save smaller JPEG copies instead of original photos (up to
                  2400 px). Verify fine print.
                </label>
              )}
              <label className="panel bg-teal-50">
                Choose up to 8 photos or PDFs
                <input
                  type="file"
                  multiple
                  disabled={
                    (!fileOnly && !authorized) || !upload.formats.length
                  }
                  accept={upload.formats.join(",")}
                  onChange={(e) => enqueue(e.target)}
                />
                <small>{uploadLabel(upload)}</small>
              </label>
              {upload.formats.includes("image/jpeg") && (
                <label>
                  Take a photo in even light with all four corners visible
                  <input
                    type="file"
                    capture="environment"
                    accept="image/jpeg"
                    disabled={!fileOnly && !authorized}
                    onChange={(e) => enqueue(e.target)}
                  />
                </label>
              )}
              {problem && <p role="alert">{problem}</p>}
            </>
          )}
          {file && (
            <>
              <strong>{file.name}</strong>
              <small role="status">{status}</small>
              <div className="row">
                <button disabled={busy} onClick={() => minimize(true)}>
                  Continue in background
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Skip this file and discard its draft?"))
                      update((list) => list.slice(1));
                  }}
                >
                  Skip file
                </button>
                {file.type.startsWith("image/") && (
                  <button onClick={() => rotate((rotation + 90) % 360)}>
                    Rotate preview
                  </button>
                )}
              </div>
              <small>
                {fileOnly
                  ? "Save each file separately."
                  : "Keep this tab open. Review and add each draft separately."}
              </small>
            </>
          )}
          <div className={draft ? "documentReview" : "stack"}>
            <div className="originalPane">
              {file &&
                image &&
                (file.type.startsWith("image/") ? (
                  <a href={image} target="_blank" rel="noreferrer">
                    <img
                      style={{
                        transform: "rotate(" + rotation + "deg)",
                        width: "100%",
                        height: 260,
                        objectFit: "contain",
                        maxWidth: rotation % 180 ? 260 : 500,
                      }}
                      className="mx-auto rounded-lg"
                      src={image}
                      alt={"Original " + title}
                    />
                    <small>Open full image</small>
                  </a>
                ) : (
                  <a href={image} target="_blank" rel="noreferrer">
                    View original PDF
                  </a>
                ))}
              {draft && data.OCR && (
                <details open>
                  <summary>Compare transcription</summary>
                  <p style={{ whiteSpace: "pre-wrap" }}>{data.OCR}</p>
                </details>
              )}
            </div>
            <div className="stack">
              {notice}
              {busy && <div role="status">Saving your record…</div>}
              {file &&
                (!fileOnly || current.readyOnly) &&
                file.size <= upload.limit * 1000000 && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      className={fileOnly ? "primary" : ""}
                      onClick={() =>
                        run(async () => {
                          await api("saveOriginal", { profileId, kind }, file);
                          await advance();
                        })
                      }
                    >
                      {fileOnly ? "Save file" : "Add without extraction"}
                    </button>
                    {!fileOnly && (
                      <small>
                        Save only the file using the upload date. Draft edits
                        will be discarded. AI requests already sent may still
                        finish.
                      </small>
                    )}
                  </>
                )}
              {file &&
                !current.readyOnly &&
                !draft &&
                (current.error ? (
                  <div>
                    <p role="alert">{current.error}</p>
                    <button
                      onClick={() =>
                        update((list) => [{ file }, ...list.slice(1)])
                      }
                    >
                      {fileOnly ? "Retry preparation" : "Retry extraction"}
                    </button>
                    {!fileOnly &&
                      file.size <= upload.limit * 1000000 &&
                      upload.formats.includes(file.type) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            update((list) => [
                              { file, draft: { manual: true } },
                              ...list.slice(1),
                            ])
                          }
                        >
                          Enter manually and keep file
                        </button>
                      )}
                  </div>
                ) : (
                  <div role="status">
                    {fileOnly
                      ? "Preparing file…"
                      : "Extracting details with Gemini…"}
                  </div>
                ))}
              {draft && file && (
                <form
                  key={jobs.length}
                  className="stack"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    run(async () => {
                      await api(
                        "addDocument",
                        {
                          profileId,
                          kind,
                          ...draft,
                          ...additions(form),
                          localTime: form.get("date"),
                          date: new Date(
                            String(form.get("date")),
                          ).toISOString(),
                          data: Object.fromEntries(
                            [...fields[kind], "Medicine use"].map((key) => [
                              key,
                              form.get(key) ?? "",
                            ]),
                          ),
                        },
                        file,
                      );
                      await advance();
                    });
                  }}
                >
                  {draft.manual ? (
                    <h3>Enter details from the original</h3>
                  ) : (
                    <>
                      <h3>Review extracted details</h3>
                      <strong>{data.Review}</strong>
                      <div className="panel bg-amber-50">
                        <strong>AI draft • Check against the original</strong>
                        <p>
                          {data.Uncertainty ||
                            "Check for missing or misread information."}
                        </p>
                      </div>
                    </>
                  )}
                  <label>
                    Document date and time
                    <input
                      type="datetime-local"
                      name="date"
                      required
                      defaultValue={date || local(new Date().toISOString())}
                    />
                    {!date && (
                      <small>
                        Document date unclear. The upload time is shown as a
                        fallback.
                      </small>
                    )}
                  </label>
                  <RecordFields kind={kind} data={data} />
                  <ItemEditor kind={kind} data={data} />
                  <VisitSelect kind={kind} visits={visits} />
                  <p>
                    By clicking Add, you confirm that you reviewed these
                    details.
                  </p>
                  <div className="row">
                    <button disabled={busy} type="button" onClick={discard}>
                      Cancel
                    </button>
                    <button disabled={busy} className="primary" type="submit">
                      Add
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}

async function photo(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error("Image conversion failed"))),
        "image/jpeg",
        0.92,
      ),
    );
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {
      type: "image/jpeg",
    });
  } finally {
    bitmap.close();
  }
}
