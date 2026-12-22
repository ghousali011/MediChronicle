import { useState } from "react";
import { api, download, Data, useTask } from "./ui";
import { Pill } from "lucide-react";

export function Archive() {
  const { run, busy, notice } = useTask();
  const [progress, set] = useState("");
  return (
    <>
      <button
        disabled={busy}
        onClick={() => {
          if (
            !confirm(
              "Download all family profiles, conversations, revisions and original files in an unencrypted ZIP? Store it securely.",
            )
          )
            return;
          run(async () => {
            try {
              set("Preparing history…");
              const { zipSync, strToU8 } = await import("fflate");
              const history = await api("export");
              const files: Record<string, Uint8Array> = {};
              const attachments = history.profiles.flatMap((p: Data) =>
                p.records
                  .filter((e: Data) => e.mime)
                  .map((e: Data) => ({ profileId: p.id, e })),
              );
              for (const [i, { profileId, e }] of attachments.entries()) {
                set(
                  "Downloading file " + (i + 1) + " of " + attachments.length,
                );
                const response = await fetch("/api/file", {
                  method: "POST",
                  headers: { "x-mc": "1", "Content-Type": "application/json" },
                  body: JSON.stringify({
                    profileId,
                    id: e.id,
                    version: e.version,
                  }),
                });
                if (
                  !response.ok ||
                  !response.headers.has("Content-Disposition")
                )
                  throw Error(
                    "Could not download every original. Refresh and retry the export.",
                  );
                e.archivePath =
                  "originals/" +
                  profileId +
                  "/" +
                  e.id +
                  "." +
                  e.mime.split("/")[1];
                files[e.archivePath] = new Uint8Array(
                  await response.arrayBuffer(),
                );
              }
              files["history.json"] = strToU8(JSON.stringify(history, null, 2));
              download(
                new Blob([new Uint8Array(zipSync(files, { level: 0 }))], {
                  type: "application/zip",
                }),
                "MediChronicle.zip",
              );
            } finally {
              set("");
            }
          });
        }}
      >
        {progress || "Download complete history with originals (ZIP)"}
      </button>
      {notice}
    </>
  );
}
export function Medicines({
  entries,
  edit,
}: {
  entries: Data[];
  edit: (e: Data) => void;
}) {
  const [filter, choose] = useState("All");
  const medicines = entries.flatMap((e) => {
    const items: Data[] = e.items?.length
      ? e.items
      : [
          {
            name: e.data.Medicine || e.data.Medicines,
            strength: e.data.Strength,
            dose: e.data["Actual dose"] || e.data.Dosage,
            frequency: e.data.Frequency,
            use: e.data.Status || e.data["Medicine use"],
          },
        ];
    return items
      .filter((m) => m.name)
      .map((m) => ({ e, m, status: m.use || "Unknown" }));
  });
  const options = ["All", ...new Set(medicines.map((m) => m.status))];
  const active = options.includes(filter) ? filter : "All";
  return (
    <section className="panel stack">
      <div className="spread">
        <h3 className="row">
          <Pill size={20} />
          My medicines
        </h3>
        <small>{medicines.length} entries</small>
      </div>
      <select
        aria-label="Medication status"
        value={active}
        onChange={(e) => choose(e.target.value)}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      <div className="grid2">
        {medicines
          .filter((x) => active === "All" || x.status === active)
          .map(({ m, e, status }, i) => (
            <button
              className="medicineTile"
              key={e.id + i}
              onClick={() => edit(e)}
            >
              <small>
                {e.kind === "Taken" ? "Logged use" : "Prescribed"} ·{" "}
                {e.date.slice(0, 10)}
              </small>
              <strong>
                {m.name} {m.strength}
              </strong>
              <span>
                {[m.dose, m.frequency, m.duration, m.route]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <b>{status}</b>
              {m.reaction && <small>Reported reaction · {m.reaction}</small>}
            </button>
          ))}
      </div>
    </section>
  );
}
