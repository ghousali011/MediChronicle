import { clock, reminderDue } from "../lib/clock";
import { useState } from "react";
import { Bell, CalendarCheck, Stethoscope, Activity } from "lucide-react";
import {
  dayKey,
  nextDay,
  patterns,
  doctorsFor,
  reminderTypes,
} from "../lib/care";
import { urgentWarning } from "../lib/companion";
import { api, Data, Modal, useTask } from "./ui";

type Item = Data & {
  id: string;
  date: string;
  kind: string;
  data: Record<string, string>;
};
export function checkDate(e: Data) {
  if (e.kind !== "Memory" || e.data.Outcome === "Recovered") return "";
  if (e.data["Follow-up"]) return e.data["Follow-up"];
  if (
    e.data.Category === "Symptom" &&
    !e.data["Check-ins"] &&
    Date.now() - Date.parse(e.date) < 30 * 86400000
  )
    return nextDay(e.date.slice(0, 10));
  return "";
}
export default function CarePlan({
  records,
  profileId,
  content,
  reload,
  source,
}: {
  records: Data[];
  profileId: string;
  content: Data;
  reload: () => Promise<void>;
  source: (id: string) => void;
}) {
  const [query, search] = useState(""),
    [item, open] = useState<Data>(),
    [type, choose] = useState("Personal"),
    [outcome, select] = useState("");
  const { busy, run, notice } = useTask();
  const today = dayKey(),
    items = records as Item[],
    matches = doctorsFor(items, query),
    groups = patterns(items);
  const reminders: Data[] = content.reminders;
  const memories = items
    .filter(
      (e) =>
        e.kind === "Memory" &&
        (checkDate(e) || e.data.Category === "Symptom" || e.data["Check-ins"]),
    )
    .sort((a, b) => (checkDate(a) || "z").localeCompare(checkDate(b) || "z"));
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zone = item?.data.zone || (item?.existing ? "UTC" : deviceZone);
  function schedule(
    data: Data = {},
    day = clock(deviceZone).day,
    existing?: Data,
  ) {
    choose(data.type || "Personal");
    open({ data, day, existing });
  }
  function send(action: string, body: Data) {
    run(async () => {
      await api(action, { ...body, profileId });
      await reload();
      open(undefined);
    });
  }
  const warning = urgentWarning(query);
  return (
    <div className="stack carePlan">
      <div className="spread">
        <p>Check-ins and reminders for this profile</p>
        <button className="primary" onClick={() => schedule()}>
          <Bell size={17} />
          Add reminder
        </button>
      </div>
      {!item && notice}
      <div className="grid2">
        <section className="panel stack">
          <h3 className="row">
            <CalendarCheck size={20} /> How are you feeling?
          </h3>
          <small>
            New symptom memories prompt a check-in the next day. Set another
            date when you reply.
          </small>
          {!memories.length && (
            <p>Save a symptom in AI assistant to start tracking it.</p>
          )}
          {memories.map((m) => (
            <div key={m.id} className="stack line">
              <div className="spread">
                <strong>{m.date.slice(0, 10)}</strong>
                <span className="badge">
                  {checkDate(m)
                    ? (checkDate(m) <= today ? "Due · " : "Next · ") +
                      checkDate(m)
                    : m.data.Outcome || "Open"}
                </span>
              </div>
              <p>{m.data.Notes}</p>
              {m.data.Severity && (
                <small>Initial severity · {m.data.Severity}/10</small>
              )}
              {m.data["Check-ins"] && <p>{m.data["Check-ins"]}</p>}
              {m.data.Outcome === "Worse" && (
                <p className="danger">
                  Contact a clinician promptly. For severe or urgent symptoms
                  call local emergency services now.
                </p>
              )}
              <div className="row">
                <button
                  onClick={() => {
                    select("");
                    open({ memory: m });
                  }}
                >
                  Check in
                </button>
                <button onClick={() => source(m.id)}>View note</button>
                {checkDate(m) && (
                  <button
                    onClick={() =>
                      schedule(
                        {
                          type: "Symptom check-in",
                          title: "Check in · " + m.data.Notes.slice(0, 90),
                        },
                        checkDate(m) < today ? today : checkDate(m),
                      )
                    }
                  >
                    Set reminder
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
        <section className="panel stack">
          <h3 className="row">
            <Bell size={19} />
            Reminders
          </h3>
          <small>
            Personal reminders are private and stay separate from shared
            records. Completing one does not log medicine use.
          </small>
          {!reminders.length && <p>No personal reminders yet.</p>}
          {reminders
            .slice()
            .reverse()
            .map((r) => (
              <div className="stack line" key={r.id}>
                <strong>{r.data.title}</strong>
                <small>
                  {r.data.type} · {r.date.slice(0, 10)} {r.data.time}{" "}
                  {r.data.zone || "UTC"}{" "}
                  {r.data.until && " · Daily through " + r.data.until} ·{" "}
                  {r.data.email ? "Email " + r.status : "In app"}
                </small>
                <div className="row">
                  {reminderDue(r.date.slice(0, 10), r.data) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        send("completeReminder", {
                          id: r.id,
                          version: r.version,
                        })
                      }
                    >
                      Done
                    </button>
                  )}
                  <button
                    onClick={() => schedule(r.data, r.date.slice(0, 10), r)}
                  >
                    Edit reminder
                  </button>
                  <button
                    disabled={busy}
                    className="danger"
                    onClick={() => {
                      if (confirm("Remove this reminder and any repeats?"))
                        send("removeReminder", {
                          id: r.id,
                          version: r.version,
                        });
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          {items
            .filter(
              (e) =>
                e.kind !== "Memory" &&
                e.data["Follow-up status"] !== "Completed" &&
                e.data["Follow-up"] >= today,
            )
            .map((e) => (
              <div key={e.id} className="spread line">
                <p>
                  {e.data.Doctor || e.kind} · {e.data["Follow-up"]}
                </p>
                <button
                  onClick={() =>
                    schedule(
                      {
                        title: "Follow-up · " + (e.data.Doctor || e.kind),
                        type: "Appointment",
                      },
                      e.data["Follow-up"],
                    )
                  }
                >
                  Set reminder
                </button>
              </div>
            ))}
        </section>
      </div>
      <section className="panel stack">
        <h3 className="row">
          <Activity size={20} />
          Patterns in your history
        </h3>
        <small>
          Repeated mentions on different dates can describe the same episode or
          a negative finding. Check the sources before drawing conclusions.
        </small>
        {!groups.length && <p>No repeated topics found on separate dates.</p>}
        {groups.map((g) => (
          <details key={g.label}>
            <summary>
              {g.label} · {g.days} dates · {g.items.at(-1)!.date.slice(0, 10)}{" "}
              to {g.items[0].date.slice(0, 10)}
            </summary>
            <div className="row mt-2">
              {g.items.map((e) => (
                <button key={e.id} onClick={() => source(e.id)}>
                  {e.date.slice(0, 10)} · {e.kind}
                  {e.data.Severity && " · " + e.data.Severity + "/10"}
                </button>
              ))}
              <button className="selected" onClick={() => search(g.label)}>
                Find previous doctors
              </button>
            </div>
          </details>
        ))}
      </section>
      <section className="panel stack">
        <h3 className="row">
          <Stethoscope size={20} />
          Match previous doctors
        </h3>
        <label>
          Symptom, doctor or specialty
          <input
            type="search"
            value={query}
            placeholder="e.g. sore throat or ENT"
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <small>
          Matches use text from past records and selected specialties. They do
          not measure quality or determine who should treat you.
        </small>
        {warning ? (
          <p className="danger" role="alert">
            {warning}
          </p>
        ) : !matches.length ? (
          <p>
            No match in this profile. Consider a primary care clinician for
            routine concerns.
          </p>
        ) : (
          matches.map((d, i) => (
            <div className="stack line" key={i}>
              <div className="spread">
                <strong>
                  {[d.name, d.specialty, d.place].filter(Boolean).join(" · ")}
                </strong>
                <span className="badge">{d.reason}</span>
              </div>
              <div className="row">
                {d.matches.map((e) => (
                  <button key={e.id} onClick={() => source(e.id)}>
                    {e.date.slice(0, 10)} · {e.kind}
                  </button>
                ))}
                <button
                  onClick={() =>
                    schedule({
                      type: "Appointment",
                      title: "Contact " + d.name,
                    })
                  }
                >
                  Remind me to contact
                </button>
              </div>
            </div>
          ))
        )}
      </section>
      {item && (
        <Modal
          close={() => {
            if (!busy) open(undefined);
          }}
        >
          {item.memory ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                send("checkIn", {
                  id: item.memory.id,
                  version: item.memory.version,
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                });
              }}
            >
              <h2>Symptom check-in</h2>
              <p>{item.memory.data.Notes}</p>
              <label>
                How are you now?
                <select
                  name="outcome"
                  required
                  value={outcome}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">Choose…</option>
                  {["Recovered", "Improving", "Unchanged", "Worse"].map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
              {outcome === "Worse" && (
                <p role="alert" className="danger">
                  Contact a clinician promptly. If severe or urgent, call local
                  emergency services now. Do not wait for another check-in.
                </p>
              )}
              <label>
                Severity now (optional, 0–10)
                <input type="number" name="severity" min="0" max="10" />
              </label>
              {outcome !== "Recovered" && (
                <label>
                  Next check-in (optional)
                  <input
                    name="next"
                    type="date"
                    min={today}
                    defaultValue={nextDay(today)}
                  />
                </label>
              )}
              <small>
                This updates your patient note and removes the previous version
                from active shares. Personal reminders are managed separately.
              </small>
              {notice}
              <button className="primary" disabled={busy}>
                Save check-in
              </button>
            </form>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                send("scheduleReminder", {
                  id: item.existing?.id,
                  version: item.existing?.version,
                  day: f.get("day"),
                  data: {
                    type,
                    title: f.get("title"),
                    time: f.get("time"),
                    zone,
                    email: f.has("email"),
                    confirmed: f.has("confirmed"),
                    until: f.get("until") || undefined,
                  },
                });
              }}
            >
              <h2>{item.existing ? "Edit reminder" : "Add reminder"}</h2>
              <label>
                Reminder type
                <select value={type} onChange={(e) => choose(e.target.value)}>
                  {reminderTypes.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Title
                <input
                  required
                  maxLength={140}
                  name="title"
                  defaultValue={item.data.title}
                />
              </label>
              <label>
                Date ({zone})
                <input
                  name="day"
                  required
                  type="date"
                  min={clock(zone).day}
                  defaultValue={
                    item.day < clock(zone).day ? clock(zone).day : item.day
                  }
                />
              </label>
              <label>
                Time ({zone})
                <input
                  type="time"
                  required
                  name="time"
                  defaultValue={item.data.time || "08:00"}
                />
              </label>
              <label>
                Repeat daily through (optional)
                <input
                  type="date"
                  min={clock(zone).day}
                  name="until"
                  defaultValue={item.data.until}
                />
              </label>
              <small>
                Daily emails repeat through the end date. Mark Done to advance
                the checklist to tomorrow. In-app alerts update while this page
                is open.
              </small>
              {type === "Medication" && (
                <label className="row">
                  <input type="checkbox" name="confirmed" required />I have
                  confirmed my medication schedule with a clinician or
                  pharmacist.
                </label>
              )}
              <label className="row">
                <input
                  type="checkbox"
                  disabled={!content.emailReady}
                  name="email"
                  defaultChecked={content.emailReady && item.data.email}
                />
                Email the account owner a private reminder
              </label>
              <small>
                {content.emailReady
                  ? "Email depends on scheduler frequency and may arrive late. Messages contain no health details."
                  : "Email delivery is not configured. In-app reminders still work."}
              </small>
              {notice}
              <button className="primary" disabled={busy}>
                Save reminder
              </button>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}
