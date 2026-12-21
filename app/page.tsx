"use client";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Users,
  History,
  Stethoscope,
  ClipboardList,
  FlaskConical,
  Pill,
  Sparkles,
  QrCode,
  Settings,
  Plus,
  LogOut,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  Data,
  date,
  Details,
  download,
  Modal,
  Logo,
  RecordCard,
  Trace,
  useTask,
} from "./ui";
import { kinds } from "../lib/fields";
import Auth from "./auth";
import Editor from "./editor";
import Sharing from "./share";
const tabs = [
  "Dashboard",
  "My profiles",
  "Medical timeline",
  "Visits",
  "Prescriptions",
  "Lab reports",
  "Medications",
  "AI assistant",
  "Share history",
  "Settings",
];
const icons = [
  LayoutDashboard,
  Users,
  History,
  Stethoscope,
  ClipboardList,
  FlaskConical,
  Pill,
  Sparkles,
  QrCode,
  Settings,
];
const types = ["", "", "", "Visit", "Prescription", "Lab", "Taken"];
export default function Page() {
  const [deletion, deleting] = useState("");
  const [user, login] = useState<Data | null>(),
    [profiles, save] = useState<Data[]>([]),
    [profile, select] = useState<Data>(),
    [content, load] = useState<Data>(),
    [tab, change] = useState(0),
    [editor, edit] = useState<Data>(),
    [query, search] = useState(""),
    [filter, filterBy] = useState(""),
    [focus, show] = useState("");
  const { run, notice, busy, set } = useTask();
  async function refresh(id?: string) {
    const { profiles } = await api("home");
    const p =
      profiles.find((p: Data) => p.id === (id || profile?.id)) || profiles[0];
    const next = await api("list", { profileId: p.id });
    save(profiles);
    select(p);
    load(next);
  }
  useEffect(() => {
    run(async () => {
      if (location.hash.match(/^#(verify|reset)=/)) {
        login(null);
        return;
      }
      const r = await api("me").catch(() => null);
      if (r?.admin) {
        location.replace("/admin");
        return;
      }
      login(r);
      if (r) await refresh();
    });
  }, []);
  if (user === null) return <Auth />;
  if (!profile || !content || !user)
    return (
      <main>
        <Logo />
        {notice}
      </main>
    );
  const profileId = profile.id;
  const records: Data[] = content.records.filter(
    (e: Data) => e.kind !== "Chat",
  );
  const chats: Data[] = content.records.filter((e: Data) => e.kind === "Chat");
  function go(i: number, id = "") {
    change(i);
    search("");
    filterBy("");
    show(id);
    set("");
    window.scrollTo(0, 0);
  }
  const subset = (k: string) =>
    records.filter(
      (e) => e.kind === k || (k === "Taken" && e.kind === "Prescribed"),
    );
  const list = (types[tab] ? subset(types[tab]) : records).filter(
    (e) =>
      (!focus || focus === e.id) &&
      (!filter || e.kind === filter) &&
      JSON.stringify([e.data, e.date, e.kind])
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  function erase(e: Data) {
    if (confirm("Permanently delete this item and any attached file?"))
      run(async () => {
        await api("delete", { id: e.id, profileId });
        await refresh();
        show("");
      });
  }
  const add = (kind: string) => edit({ kind });
  const reminders = records.filter(
    (e) => e.data["Follow-up"] >= new Date().toISOString().slice(0, 10),
  );
  return (
    <div className="shell">
      <aside>
        <Logo />
        <nav>
          {tabs.map((t, i) => {
            const Icon = icons[i];
            return (
              <button
                key={t}
                className={tab === i ? "selected" : ""}
                onClick={() => go(i)}
              >
                <Icon size={19} />
                {t}
              </button>
            );
          })}
        </nav>
      </aside>
      <main className="stack">
        <header className="spread">
          <div>
            <span className="eyebrow">Patient workspace</span>
            <h2>{tabs[tab]}</h2>
          </div>
          <div className="row">
            <select
              aria-label="Current profile"
              style={{ width: "auto", maxWidth: 210 }}
              disabled={busy}
              value={profileId}
              onChange={(e) => {
                const id = e.target.value;
                run(async () => {
                  await refresh(id);
                  go(0);
                });
              }}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.data.Name} · {p.data.Relationship}
                </option>
              ))}
            </select>
            <button
              aria-label="Sign out"
              onClick={() =>
                run(async () => {
                  await api("logout");
                  location.replace("/");
                })
              }
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>
        {notice}
        {editor && (
          <Editor
            item={editor}
            profileId={profileId}
            close={() => {
              edit(undefined);
              run(() => refresh());
            }}
            done={async (id) => {
              await refresh(id);
              edit(undefined);
              set("Changes saved");
            }}
          />
        )}
        {tab === 0 && (
          <>
            <section className="hero stack">
              <Trace />
              <span className="eyebrow">Health overview</span>
              <h1>Welcome, {user.name.split(" ")[0]}</h1>
              <p>Viewing the health history of {profile.data.Name}</p>
              <div className="row">
                <button onClick={() => add("Visit")}>
                  <Plus size={18} />
                  Add medical visit
                </button>
                <button onClick={() => go(8)}>
                  <QrCode size={18} />
                  Share history
                </button>
              </div>
            </section>
            <div className="cards">
              {[3, 4, 5, 6].map((i) => {
                const Icon = icons[i];
                return (
                  <button
                    className="panel stat stack text-left justify-stretch"
                    key={i}
                    onClick={() => go(i)}
                  >
                    <div className="spread">
                      <Icon />
                      <b>
                        {
                          subset(types[i]).filter(
                            (e) => i !== 6 || e.data.Status === "Active",
                          ).length
                        }
                      </b>
                    </div>
                    {i === 6 ? "Active medications" : tabs[i]}
                  </button>
                );
              })}
            </div>
            <h3>Quick actions</h3>
            <div className="row">
              {[
                "Upload prescription",
                "Upload lab report",
                "Log medicine taken",
                "Ask AI",
              ].map((v, i) => {
                const Icon = icons[i + 4];
                return (
                  <button
                    key={v}
                    onClick={() => (i === 3 ? go(7) : add(types[i + 4]))}
                  >
                    <Icon size={18} />
                    {v}
                  </button>
                );
              })}
            </div>
            <div className="grid2">
              <section className="panel stack">
                <div className="spread">
                  <h3>Recent activity</h3>
                  <button onClick={() => go(2)}>
                    Timeline <ArrowUpRight size={16} />
                  </button>
                </div>
                {!records.length && (
                  <p>
                    Add a visit, report or medication to start your timeline.
                  </p>
                )}
                {records.slice(0, 5).map((e) => (
                  <button
                    key={e.id}
                    className="spread"
                    onClick={() => go(2, e.id)}
                  >
                    {e.kind}
                    <small>{date(e.date)}</small>
                  </button>
                ))}
              </section>
              <section className="panel stack">
                <h3>Follow-ups</h3>
                {!reminders.length && <p>No upcoming follow-ups recorded.</p>}
                {reminders.map((e) => (
                  <button key={e.id} onClick={() => go(2, e.id)}>
                    {e.data.Doctor} · {e.data["Follow-up"]}
                  </button>
                ))}
                <div className="line">
                  <h3>Known allergies</h3>
                  <p>{profile.data.Allergies || "None listed in profile"}</p>
                </div>
                <h3>Recent documents</h3>
                {!records.some((e) => e.mime) && <p>No files yet.</p>}
                {records
                  .filter((e) => e.mime)
                  .slice(0, 3)
                  .map((e) => (
                    <button key={e.id} onClick={() => go(2, e.id)}>
                      {e.kind} · {date(e.date)}
                    </button>
                  ))}
              </section>
            </div>
          </>
        )}
        {tab === 1 && (
          <>
            <div className="spread">
              <h3>{profile.data.Name}</h3>
              <button className="primary" onClick={() => add("Profile")}>
                Add family profile
              </button>
            </div>
            <section className="panel stack">
              <Details data={profile.data} />
              <button onClick={() => edit({ ...profile, kind: "Profile" })}>
                Edit profile
              </button>
            </section>
          </>
        )}
        {tab >= 2 && tab <= 6 && (
          <>
            <div className="row">
              <button
                className="primary"
                onClick={() => add(types[tab] || "Visit")}
              >
                <Plus size={18} />
                {tab === 6
                  ? "Log actual use"
                  : tab === 4
                    ? "Upload prescription"
                    : tab === 5
                      ? "Upload lab report"
                      : "Add record"}
              </button>
              {tab === 6 && (
                <button onClick={() => add("Prescribed")}>
                  Add prescribed medicine
                </button>
              )}
              {focus && <button onClick={() => show("")}>Show all</button>}
            </div>
            <div className="grid2">
              <input
                type="search"
                placeholder="Search records or dates"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {tab === 2 && (
                <select
                  value={filter}
                  onChange={(e) => filterBy(e.target.value)}
                >
                  <option value="">All events</option>
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              )}
            </div>
            {!list.length && (
              <div className="panel">
                <p>No matching records for {profile.data.Name}.</p>
              </div>
            )}
            {list.map((e) => (
              <RecordCard key={e.id} e={e}>
                <button onClick={() => edit(e)}>
                  {e.status === "unverified" ? "Review extraction" : "Edit"}
                </button>
                {e.mime && (
                  <button
                    onClick={() =>
                      run(() => api("file", { id: e.id, profileId }))
                    }
                  >
                    Download original
                  </button>
                )}
                {e.mime &&
                  ["Lab", "Prescription"].includes(e.kind) &&
                  e.status !== "verified" && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Send this file to Gemini for extraction?"))
                          run(async () => {
                            try {
                              edit(
                                await api("extract", { id: e.id, profileId }),
                              );
                            } finally {
                              await refresh();
                            }
                          });
                      }}
                    >
                      Extract with AI
                    </button>
                  )}
                <button className="danger" onClick={() => erase(e)}>
                  Delete
                </button>
              </RecordCard>
            ))}
          </>
        )}
        {tab === 7 && (
          <>
            <form
              className="panel stack"
              onSubmit={(ev) => {
                ev.preventDefault();
                const form = ev.currentTarget;
                const question = new FormData(form).get("question");
                const summary =
                  (ev.nativeEvent as SubmitEvent).submitter?.id === "summary";
                run(async () => {
                  await api("ask", {
                    profileId,
                    question: summary
                      ? "Summarize my medical history"
                      : question,
                    summary,
                  });
                  form.reset();
                  await refresh();
                });
              }}
            >
              <Sparkles className="icon" />
              <h2>Ask about {profile.data.Name}’s history</h2>
              <p>
                Gemini, or Groq if Gemini fails, uses health profile details.
                Questions and summaries use all clinical records for this
                profile. Large histories may require multiple AI requests. Check
                answers against your originals. This is not medical advice.
              </p>
              <textarea
                name="question"
                placeholder="Which medicines did I actually take last month?"
              />
              <div className="row">
                <button disabled={busy} className="primary">
                  Ask AI
                </button>
                <button id="summary" disabled={busy}>
                  Generate summary
                </button>
              </div>
            </form>
            {chats.map((e) => (
              <div key={e.id} className="panel stack">
                <strong>{e.data.question}</strong>
                {e.data.recordCount != null && (
                  <small>Overview across {e.data.recordCount} records</small>
                )}
                <p>{e.data.answer}</p>
                <div className="row">
                  {e.data.links.map((id: string, i: number) => (
                    <button key={i} onClick={() => go(2, id)}>
                      Source {e.data.sources[i]}
                    </button>
                  ))}
                  <button onClick={() => erase(e)}>Delete conversation</button>
                </div>
              </div>
            ))}
          </>
        )}
        {tab === 8 && (
          <Sharing
            key={profileId}
            records={records}
            shares={content.shares}
            profileId={profileId}
            reload={refresh}
          />
        )}
        {tab === 9 && (
          <section className="panel stack">
            <ShieldCheck className="icon" />
            <h3>{user.name}</h3>
            <p>{user.email}</p>
            <button
              onClick={() =>
                run(async () =>
                  download(
                    new Blob([JSON.stringify(await api("export"), null, 2)], {
                      type: "application/json",
                    }),
                    "history.json",
                  ),
                )
              }
            >
              Export all profiles and records (JSON)
            </button>
            <p>Download original files separately from the timeline.</p>
            {["deleteProfile", "deleteAccount"].map((a, i) => (
              <button
                key={a}
                className="danger"
                disabled={!i && profiles.length < 2}
                onClick={() => deleting(a)}
              >
                {i ? "Delete account and all data" : "Delete selected profile"}
              </button>
            ))}
          </section>
        )}
        {deletion && (
          <Modal close={() => deleting("")}>
            <h2>Confirm permanent deletion</h2>
            <form
              className="stack mt-4"
              onSubmit={(ev) => {
                ev.preventDefault();
                const password = new FormData(ev.currentTarget).get("password");
                run(async () => {
                  await api(deletion, { password, profileId });
                  location.replace("/");
                });
              }}
            >
              <p>
                This deletes{" "}
                {deletion === "deleteAccount"
                  ? "your account and all family profiles"
                  : profile.data.Name}{" "}
                including records and files.
              </p>
              <label>
                Current password
                <input required name="password" type="password" />
              </label>
              {notice}
              <button disabled={busy} className="danger">
                Delete permanently
              </button>
            </form>
          </Modal>
        )}
      </main>
    </div>
  );
}
