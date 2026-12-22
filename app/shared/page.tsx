"use client";
import { matchesHistory, earlierQuestions } from "../../lib/companion";
import { ContextInfo } from "../context-info";
import { useEffect, useRef, useState } from "react";
import {
  Clock,
  ChevronRight,
  MessagesSquare,
  Sparkles,
  Search,
  Send,
  X,
  Plus,
  Files,
  Cross,
  House,
  Pill,
  FlaskConical,
  ClipboardList,
  Users,
  History,
  Info,
  Activity,
  Zap,
  Menu,
  TriangleAlert,
  Stethoscope,
} from "lucide-react";
import { api, Data, Logo, Details, Modal, RecordCard, useTask } from "../ui";
import { Review, Handover } from "./clinical";
import { clinicalModes, clinicalQuestions } from "../../lib/clinical";
import "./portal.css";

const labels: Record<string, string> = {
  Prescription: "Prescriptions",
  Lab: "Lab reports",
  Visit: "Medical visits",
  Medication: "Medications",
  Allergy: "Allergies",
  Procedure: "Procedures",
  Diagnosis: "Diagnoses",
  Symptom: "Symptoms",
  Document: "Documents",
  Memory: "Patient notes",
};
const category = (e: Data) =>
  ["Prescribed", "Taken"].includes(e.kind) ? "Medication" : e.kind;
const provider = (e: Data) =>
  e.data.Doctor || e.data.Laboratory || e.data.Clinic || e.data.Hospital;
const specialties = [
  "General physician",
  "Cardiology",
  "Dermatology",
  "Medication",
  "Laboratory",
  "Full history",
];
const day = (e: Data) => e.date.slice(0, 10);
const stamp = (n: number) =>
  Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
function demographics(d: Data) {
  const birth = new Date(d["Birth date"]),
    now = new Date();
  const age =
    now.getUTCFullYear() -
    birth.getUTCFullYear() -
    Number(
      now.toISOString().slice(5, 10) < String(d["Birth date"]).slice(5, 10),
    );
  return [
    age >= 0 && age < 150 ? age + " years" : null,
    d.Gender,
    d["Blood group"],
  ]
    .filter(Boolean)
    .join("  •  ");
}
export default function Shared() {
  const [offline, hide] = useState(false);
  const [view, set] = useState<Data>(),
    [seconds, tick] = useState(0);
  useEffect(() => {
    const token = location.hash.slice(1);
    let alive = true,
      timer: ReturnType<typeof setInterval>,
      checking = false;
    function stop() {
      if (!alive) return;
      alive = false;
      clearInterval(timer);
      set({ error: true });
    }
    api("shared", { token })
      .then((r) => {
        if (!alive) return;
        const update = () => {
          const left = Math.ceil((Date.parse(r.expires) - Date.now()) / 1000);
          if (left <= 0) stop();
          else tick(left);
        };
        set({ ...r, token });
        update();
        if (!alive) return;
        let count = 0;
        timer = setInterval(() => {
          update();
          if (alive && ++count % 5 === 0 && !checking) {
            checking = true;
            api("heartbeat", { token, snapshot: r.snapshot })
              .then(() => {
                if (alive) hide(false);
              })
              .catch((err) => {
                if (!alive) return;
                if ([401, 403, 410, 400].includes(err.status)) stop();
                else hide(true);
              })
              .finally(() => {
                checking = false;
              });
          }
        }, 1000);
      })
      .catch(stop);
    window.addEventListener("pagehide", stop);
    window.addEventListener("hashchange", stop);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("hashchange", stop);
    };
  }, []);
  if (!view || view.error)
    return (
      <main>
        <Logo />
        <h2 className="mt-10">
          {view ? "Access expired or unavailable" : "Checking access…"}
        </h2>
      </main>
    );
  return (
    <>
      {offline && (
        <main role="status">Access paused. Reconnecting securely…</main>
      )}
      <div style={offline ? { display: "none" } : undefined} inert={offline}>
        <Portal view={view} seconds={seconds} />
      </div>
    </>
  );
}
const icons: Record<string, typeof Files> = {
  "": House,
  Prescription: Pill,
  Lab: FlaskConical,
  Review: ClipboardList,
  Handover: Users,
  Visit: Stethoscope,
  Medication: Pill,
  Allergy: TriangleAlert,
  Symptom: Activity,
};
function ActivityChart({ records }: { records: Data[] }) {
  const counts = new Map<string, number>();
  for (const e of records) {
    const date = day(e);
    counts.set(date, (counts.get(date) || 0) + 1);
  }
  const points = Array.from(counts).slice(0, 6).reverse();
  const max = Math.max(...points.map(([, n]) => n));
  const coords = points.map(([, n], i) => [
    points.length === 1 ? 180 : 32 + (i * 296) / (points.length - 1),
    115 - (85 * n) / max,
  ]);
  return (
    <section className="panel">
      <h3>
        <Activity />
        Record activity
      </h3>
      <small>
        Shared records per date · {points[0][0]}
        {points.length > 1 && " to " + points.at(-1)![0]}
      </small>
      <svg
        viewBox="0 0 360 148"
        role="img"
        aria-label={points.map(([d, n]) => d + " — " + n).join(", ")}
      >
        {[30, 72, 115].map((y) => (
          <path key={y} d={`M12 ${y}H348`} stroke="#dce7eb" />
        ))}
        <polyline
          points={coords.join(" ")}
          fill="none"
          stroke="#009c89"
          strokeWidth="3"
        />
        {coords.map(([x, y], i) => (
          <g key={i} textAnchor="middle" fontSize="12" fill="currentColor">
            <circle cx={x} cy={y} r="5" fill="#009c89" />
            <text x={x} y={y - 11}>
              {points[i][1]}
            </text>
            <text x={x} y="136">
              {points[i][0].slice(5)}
            </text>
          </g>
        ))}
      </svg>
    </section>
  );
}
function Portal({ view, seconds }: { view: Data; seconds: number }) {
  const { data, token, snapshot } = view,
    records: Data[] = view.records;
  const has = (scope: string) => view.scope.includes(scope);
  const groups = Object.keys(labels).filter((k) =>
    records.some((e) => category(e) === k),
  );
  const [tab, select] = useState(""),
    [global, search] = useState(""),
    [query, filter] = useState(""),
    [doctor, choose] = useState(""),
    [from, start] = useState(""),
    [to, end] = useState(""),
    [old, sort] = useState(false);
  const [detail, show] = useState<Data>(),
    [chat, open] = useState(false),
    [threads, save] = useState<Data[][]>([[]]),
    [index, switchTo] = useState(0),
    [draft, type] = useState("");
  const [specialty, focus] = useState(specialties[0]),
    [summaries, cache] = useState<Data>({}),
    [summaryPanel, expand] = useState(false);
  const { run, busy, notice } = useTask(),
    conversation = threads[index],
    summary = summaries[specialty];
  type Focus = (typeof clinicalModes)[number];
  const [modes, setModes] = useState<Focus[]>(["General review"]);
  const [report, saveReport] = useState<Data>();
  function discuss(mode: Focus, question: string) {
    if (busy) return;
    if (conversation.length || draft) {
      save([...threads, []]);
      setModes([...modes, mode]);
      switchTo(threads.length);
    } else setModes(modes.map((m, i) => (i === index ? mode : m)));
    type(question);
    open(true);
  }
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [conversation, chat]);
  const [menu, toggle] = useState(false);
  function go(k: string, term = "") {
    toggle(false);
    select(k);
    search("");
    filter(term);
    choose("");
    start("");
    end("");
    sort(false);
    window.scrollTo(0, 0);
  }
  const matches = (e: Data, q: string) =>
    matchesHistory(
      [
        labels[category(e)],
        e.kind,
        day(e),
        e.status,
        ...Object.values(e.data),
      ].join(" "),
      q,
    );
  const items = records.filter((e) => category(e) === tab);
  const filtered = items.filter(
    (e) =>
      matches(e, query) &&
      (!doctor || provider(e) === doctor) &&
      (!from || day(e) >= from) &&
      (!to || day(e) <= to),
  );
  if (old) filtered.reverse();
  const providers = [...new Set(items.map(provider).filter(Boolean))];
  function rows(list: Data[]) {
    return list.map((e) => {
      const d = e.data;
      const title =
        (e.kind === "Memory" && d.Category) ||
        d.Diagnosis ||
        d["Documented diagnosis"] ||
        d.Reason ||
        d.Medicine ||
        d.Allergen ||
        d.Procedure ||
        d.Condition ||
        d.Symptom ||
        d.Title ||
        provider(e) ||
        labels[category(e)];
      return (
        <button className="entry" key={e.ref} onClick={() => show(e)}>
          <span>
            <small>{day(e)}</small>
            <br />
            {e.kind === "Lab" ? "Lab report" : e.kind}
          </span>
          <span>
            <strong>{title}</strong>
            <p>
              {[
                provider(e) !== title && provider(e),
                d.Medicines || d.Results || d.Reaction || d.Strength || d.Notes,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </span>
          <ChevronRight size={18} />
        </button>
      );
    });
  }
  function response(r: Data) {
    return (
      <div className="stack">
        <p>{r.answer}</p>
        <ContextInfo reply={r} />
        <div className="row">
          {r.sources.map((n: number) => (
            <button key={n} onClick={() => show(records[n - 1])}>
              Source {n}
            </button>
          ))}
        </div>
      </div>
    );
  }
  function ask(question: string) {
    if (!question.trim() || busy) return;
    run(async () => {
      const result = await api("sharedAsk", {
        token,
        snapshot,
        question,
        focus: modes[index],
        earlier: earlierQuestions(
          question,
          conversation.slice(0, -8).map((r) => r.question),
        ),
        history: conversation.slice(-8).map((r) => ({
          question: r.question,
          answer: r.answer.slice(0, 3000),
        })),
      });
      save((prev) => prev.map((t, i) => (i === index ? [...t, result] : t)));
      type("");
    });
  }
  const clock = (
    <span className="badge">
      <Clock size={14} className="inline" /> Read only · {stamp(seconds)} left
    </span>
  );
  const sections = [
    ...groups,
    ...(records.length ? ["Review"] : []),
    ...(has("Handover") ? ["Handover"] : []),
  ];
  const buttons = (quick = false) =>
    (quick ? sections : ["", ...sections]).map((k) => {
      const Icon = icons[k] || Files;
      return (
        <button
          key={k}
          aria-current={tab === k ? "page" : undefined}
          onClick={() => go(k)}
        >
          <Icon size={20} />
          {labels[k] || (k === "Review" ? "Clinical review" : k || "Overview")}
        </button>
      );
    });
  const actions = (
    <>
      {has("Summary") && (
        <button
          onClick={() => {
            go("");
            expand(true);
          }}
        >
          <Sparkles size={19} />
          AI summary
        </button>
      )}
      {has("Questions") && (
        <button
          className="ask"
          onClick={() => {
            toggle(false);
            open(true);
          }}
        >
          <MessagesSquare size={20} />
          Ask AI
        </button>
      )}
    </>
  );
  const labs = records.filter((e) => e.kind === "Lab");
  return (
    <div className={"portal greenPortal " + (chat ? "withChat" : "")}>
      <div className="rail">
        <div className="brandLine">
          <Cross size={32} />
          MediChronicle
          <button
            aria-label="Toggle navigation"
            aria-expanded={menu}
            onClick={() => toggle(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
        <div
          role="navigation"
          aria-label="Shared records"
          className={menu ? "expanded" : ""}
        >
          {buttons()}
          {actions}
        </div>
      </div>
      <main className="stack">
        <section className="panel patientBar">
          <h1>{data.Name || "Patient overview"}</h1>
          {demographics(data) && <strong>{demographics(data)}</strong>}
          {clock}
          {data.Allergies && (
            <strong className="alertChip">
              <TriangleAlert size={18} /> Allergies · {data.Allergies}
            </strong>
          )}
        </section>
        {records.length > 0 && (
          <div className="portalSearch">
            <Search size={19} />
            <input
              type="search"
              aria-label="Search all shared records"
              placeholder="Search all shared records"
              value={global}
              onChange={(e) => search(e.target.value)}
            />
          </div>
        )}
        {global.trim() && (
          <section className="panel stack">
            <div className="spread">
              <h3>Search results</h3>
              <button onClick={() => search("")}>Clear</button>
            </div>
            {!records.some((e) => matches(e, global)) && (
              <p>No matching records</p>
            )}
            {groups.map((k) => {
              const count = records.filter(
                (e) => category(e) === k && matches(e, global),
              ).length;
              return (
                count > 0 && (
                  <button
                    className="spread"
                    key={k}
                    onClick={() => go(k, global)}
                  >
                    {labels[k]}
                    <span className="badge">{count}</span>
                  </button>
                )
              );
            })}
          </section>
        )}
        {!chat && !detail && notice}
        {tab === "Review" && records.length ? (
          <Review view={view} show={show} discuss={discuss} />
        ) : tab === "Handover" && has("Handover") ? (
          <Handover view={view} show={show} report={report} save={saveReport} />
        ) : !tab ? (
          <>
            {summaryPanel && has("Summary") && (
              <section className="panel stack">
                <div className="spread">
                  <h3>Clinical overview</h3>
                  <button
                    aria-label="Hide summary"
                    onClick={() => expand(false)}
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="grid2">
                  <select
                    aria-label="Summary focus"
                    value={specialty}
                    onChange={(e) => focus(e.target.value)}
                  >
                    {specialties.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  {!summary && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const result = await api("sharedAsk", {
                            token,
                            snapshot,
                            specialty,
                            summary: true,
                          });
                          cache((prev) => ({ ...prev, [specialty]: result }));
                        })
                      }
                    >
                      Generate summary
                    </button>
                  )}
                </div>
                {summary && response(summary)}
                <small>
                  Gemini with Groq fallback · Check AI output against original
                  records.
                </small>
              </section>
            )}
            <div className="clinicalGrid">
              <div className="stack">
                <section className="panel">
                  <h3>
                    <History />
                    Recent history
                  </h3>
                  {records.length ? (
                    rows(records.slice(0, 3))
                  ) : (
                    <p>No records shared.</p>
                  )}
                </section>
                {labs.length > 0 && (
                  <section className="panel">
                    <h3>
                      <FlaskConical />
                      Latest labs
                    </h3>
                    {rows(labs.slice(0, 1))}
                  </section>
                )}
                {Object.values(data).some(Boolean) && (
                  <section className="panel">
                    <h3>
                      <Info />
                      Key details
                    </h3>
                    <Details data={data} />
                  </section>
                )}
              </div>
              <div className="stack">
                {records.length > 0 && <ActivityChart records={records} />}
                {(sections.length > 0 ||
                  has("Summary") ||
                  has("Questions")) && (
                  <section className="panel">
                    <h3>
                      <Zap />
                      Quick actions
                    </h3>
                    <div className="shortcuts">
                      {buttons(true)}
                      {actions}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </>
        ) : (
          <section className="panel stack">
            <div className="spread">
              <h2>
                {labels[tab]} · {filtered.length}
              </h2>
              <button onClick={() => go(tab)}>Reset filters</button>
            </div>
            <div className="filters">
              <label>
                Search this tab
                <input
                  type="search"
                  value={query}
                  onChange={(e) => filter(e.target.value)}
                />
              </label>
              {providers.length > 0 && (
                <label>
                  Doctor or facility
                  <select
                    value={doctor}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">All</option>
                    {providers.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                From
                <input
                  type="date"
                  value={from}
                  onChange={(e) => start(e.target.value)}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  value={to}
                  onChange={(e) => end(e.target.value)}
                />
              </label>
              <label>
                Sort by
                <select
                  value={old ? "old" : "new"}
                  onChange={(e) => sort(e.target.value === "old")}
                >
                  <option value="new">Newest first</option>
                  <option value="old">Oldest first</option>
                </select>
              </label>
            </div>
            <div>
              {filtered.length ? (
                rows(filtered)
              ) : (
                <p>No records match these filters.</p>
              )}
            </div>
          </section>
        )}
      </main>
      {chat && (
        <section className="consult" aria-label="AI chat">
          <div className="stack">
            <div className="spread">
              <h3>AI chat</h3>
              {clock}
              <button aria-label="Close chat" onClick={() => open(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="threadSwitch">
              <select
                aria-label="Conversations"
                disabled={busy}
                value={index}
                onChange={(e) => {
                  switchTo(+e.target.value);
                  type("");
                }}
              >
                {threads.map((t, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {t[0]?.question || "New conversation"}
                  </option>
                ))}
              </select>
              <button
                disabled={busy || !conversation.length}
                onClick={() => {
                  setModes([...modes, "General review"]);
                  save([...threads, []]);
                  switchTo(threads.length);
                  type("");
                }}
              >
                <Plus size={16} />
                New chat
              </button>
            </div>
          </div>
          <div ref={log} className="stack chatLog" aria-live="polite">
            <label>
              Clinical focus
              <select
                disabled={busy}
                value={modes[index]}
                onChange={(e) =>
                  setModes(
                    modes.map((m, i) =>
                      i === index ? (e.target.value as Focus) : m,
                    ),
                  )
                }
              >
                {clinicalModes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            {!conversation.length && (
              <>
                <h3>Ask about the shared history</h3>
                {clinicalQuestions[modes[index]].map((q) => (
                  <button key={q} disabled={busy} onClick={() => ask(q)}>
                    {q}
                  </button>
                ))}
              </>
            )}
            {conversation.map((r, i) => (
              <div key={i} className="stack">
                <strong>{r.question}</strong>
                {response(r)}
              </div>
            ))}
          </div>
          <div className="stack">
            {!detail && notice}
            <form
              className="threadSwitch"
              onSubmit={(e) => {
                e.preventDefault();
                ask(draft);
              }}
            >
              <input
                aria-label="Question"
                disabled={busy}
                maxLength={1500}
                placeholder="Ask about these records…"
                value={draft}
                onChange={(e) => type(e.target.value)}
              />
              <button
                className="primary"
                aria-label="Send"
                disabled={busy || !draft.trim()}
              >
                <Send size={18} />
              </button>
            </form>
            <small>
              Gemini with Groq fallback · Verify answers against records. Chats
              clear on reload or when access ends.
            </small>
          </div>
        </section>
      )}
      {detail && (
        <Modal close={() => show(undefined)}>
          <RecordCard e={detail}>
            {records
              .filter(
                (r) =>
                  r.source === detail.visitSource ||
                  r.visitSource === detail.source,
              )
              .map((r) => (
                <button key={r.source} onClick={() => show(r)}>
                  Open linked {r.kind} · Source {r.source}
                </button>
              ))}
            {has("Questions") && (
              <button
                disabled={busy}
                onClick={() => {
                  show(undefined);
                  discuss(
                    "General review",
                    "Explain the findings in source [" +
                      detail.source +
                      "] and compare with relevant prior records.",
                  );
                }}
              >
                Discuss this record
              </button>
            )}
            {detail.mime?.startsWith("image/") && (
              <OriginalImage
                token={token}
                snapshot={snapshot}
                id={detail.ref}
              />
            )}
            {detail.mime && (
              <button
                disabled={busy}
                onClick={() =>
                  run(() =>
                    api("sharedFile", { token, snapshot, ref: detail.ref }),
                  )
                }
              >
                Download original
              </button>
            )}
          </RecordCard>
          {notice}
        </Modal>
      )}
    </div>
  );
}

function OriginalImage({
  token,
  snapshot,
  id,
}: {
  token: string;
  snapshot: string;
  id: string;
}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    fetch("/api/sharedFile", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "x-mc": "1" },
      body: JSON.stringify({ token, snapshot, ref: id }),
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSrc("failed");
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [token, snapshot, id]);
  return src && src !== "failed" ? (
    <img
      src={src}
      alt="Original shared document"
      onError={() => setSrc("failed")}
    />
  ) : (
    <small>{src ? "Preview unavailable" : "Loading original…"}</small>
  );
}
