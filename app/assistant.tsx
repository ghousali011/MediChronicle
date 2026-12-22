import { ContextInfo } from "./context-info";
import {
  memoryDraft,
  localResponse,
  urgentWarning,
  terms,
  conceptsFor,
} from "../lib/companion";
import { useState, useRef, useEffect } from "react";
import { Plus, Send, Sparkles, Trash2, Pencil } from "lucide-react";
import { api, Data, date, useTask } from "./ui";

export default function Assistant({
  profileId,
  chats,
  records,
  edit,
  erase,
  reload,
  source,
}: {
  profileId: string;
  chats: Data[];
  records: Data[];
  edit: (item: Data) => void;
  erase: (item: Data) => void;
  reload: () => Promise<void>;
  source: (id: string) => void;
}) {
  const [authorized, authorize] = useState(false);
  const [recall, allow] = useState(false);
  const versions = new Map(records.map((e) => [e.id, e.version]));
  const memories = records.filter((e) => e.kind === "Memory");
  const [findMemory, setFindMemory] = useState("");
  const pending = chats.filter((c) => c.data.draft && !c.data.memoryState);
  const shown = memories.filter((m) => {
    if (!findMemory.trim()) return true;
    const text = Object.values(m.data).join(" ").toLowerCase();
    return (
      text.includes(findMemory.trim().toLowerCase()) ||
      conceptsFor(findMemory).some((c) => terms(text).has(c))
    );
  });
  function review(id: string, existing?: Data) {
    const msg = chats.find((c) => c.id === id)!;
    const draft = msg.data.draft || memoryDraft(msg.data.question);
    const data = existing ? { ...existing.data } : draft;
    if (
      existing &&
      !data.Notes.toLowerCase().includes(draft.Notes.toLowerCase())
    ) {
      data.Notes += "\n" + date(msg.date) + " · " + draft.Notes;
    }
    edit({
      ...existing,
      kind: "Memory",
      date: existing?.date || msg.date,
      chatSource: id,
      quote: msg.data.question,
      data,
    });
  }
  function related(text: string) {
    const tags = conceptsFor(text);
    return memories
      .filter(
        (m) =>
          m.data.Notes.toLowerCase().trim() === text.trim().toLowerCase() ||
          tags.some((t) => terms(m.data.Notes).has(t)),
      )
      .slice(0, 3);
  }
  const doctors = new Map<string, Data[]>();
  for (const entry of records) {
    const name = entry.data.Doctor?.trim();
    if (!name) continue;
    if (!doctors.has(name)) doctors.set(name, []);
    doctors.get(name)!.push(entry);
  }
  const groups = new Map<string, Data[]>();
  for (const item of chats) {
    const key = item.data.thread || item.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const [active, select] = useState(""),
    [draft, write] = useState(""),
    [search, filter] = useState("");
  const { run, busy, notice } = useTask();
  const current = groups.get(active) || [],
    first = current.at(-1)?.data;
  const title = first?.title || first?.question || "New conversation";
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [active, current.length]);
  function choose(key: string) {
    select(key);
    write("");
  }
  function ask(question: string, summary = false, refresh = false) {
    if (busy || !question.trim()) return;
    const remote = summary || !localResponse(question.trim());
    if (!authorized && remote) {
      if (
        !confirm(
          "Allow Gemini or Groq to process this profile’s medical history, questions and permitted chat context while the assistant is open?",
        )
      )
        return;
      authorize(true);
    }
    run(async () => {
      const reply = await api("ask", {
        aiConsent: remote ? "chat-v1" : undefined,
        profileId,
        thread: active || undefined,
        question,
        summary,
        refresh,
        recall,
      });
      await reload();
      choose(reply.data.thread);
    });
  }
  function manage(action: string) {
    const name =
      action === "renameChat"
        ? prompt("Conversation name", title)?.trim()
        : undefined;
    if (
      action === "renameChat"
        ? !name
        : !confirm("Permanently delete this entire conversation?")
    )
      return;
    run(async () => {
      await api(action, { profileId, thread: active, title: name });
      if (action === "deleteChat") choose("");
      await reload();
    });
  }
  return (
    <div className="assistantGrid">
      <section className="panel stack">
        <button disabled={busy} className="primary" onClick={() => choose("")}>
          <Plus size={17} />
          New chat
        </button>
        {pending.length > 0 && (
          <details className="companion">
            <summary>Review suggestions ({pending.length})</summary>
            <div className="stack">
              <small>
                Drafts use your messages. Only reviewed notes join your health
                history. Dismissed messages stay in their chats and are excluded
                from cross-chat recall.
              </small>
              {pending.map((c) => (
                <div className="stack line" key={c.id}>
                  <small>
                    {date(c.date)} · {c.data.draft.Category}
                  </small>
                  <p>{c.data.question}</p>
                  <button onClick={() => review(c.id)}>Review new note</button>
                  {related(c.data.question).map((m) => (
                    <button key={m.id} onClick={() => review(c.id, m)}>
                      Combine with {date(m.date)} · {m.data.Notes.slice(0, 50)}
                    </button>
                  ))}
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api("reviewMemory", {
                          profileId,
                          source: c.id,
                          dismiss: true,
                        });
                        await reload();
                      })
                    }
                  >
                    Dismiss
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}
        <details className="companion">
          <summary>Health memory ({memories.length})</summary>
          <div className="stack">
            <small>
              Saved notes are patient reports used in future chats and
              summaries. Deleting a note removes it from future records, but
              does not erase earlier chats.
            </small>
            <button onClick={() => edit({ kind: "Memory" })}>
              Add a memory
            </button>
            <input
              type="search"
              aria-label="Search memories"
              placeholder="Search memories"
              value={findMemory}
              onChange={(e) => setFindMemory(e.target.value)}
            />
            {shown.length === 0 && <small>No matching memories</small>}
            {shown.map((m) => (
              <div key={m.id} className="stack line">
                <small>
                  {date(m.date)} · {m.data.Category}
                </small>
                <p>{m.data.Notes}</p>
                {["Medicine", "Effect", "Reaction", "Duration", "Severity"].map(
                  (field) =>
                    m.data[field] && (
                      <small key={field}>
                        {field} · {m.data[field]}
                      </small>
                    ),
                )}
                {m.extraction?.messages?.map((id: string) => {
                  const origin = chats.find((c) => c.id === id);
                  return origin ? (
                    <details key={id}>
                      <summary>Source · {date(origin.date)}</summary>
                      <p>{origin.data.question}</p>
                      <button
                        onClick={() => choose(origin.data.thread || origin.id)}
                      >
                        Open chat
                      </button>
                    </details>
                  ) : (
                    <small key={id}>Source chat deleted</small>
                  );
                })}
                {m.data.Outcome && <strong>{m.data.Outcome}</strong>}
                {m.data["Follow-up"] && m.data.Outcome !== "Recovered" && (
                  <small>Check in · {m.data["Follow-up"]}</small>
                )}
                <div className="row">
                  <button onClick={() => edit(m)}>Update</button>
                  <button className="danger" onClick={() => erase(m)}>
                    Forget
                  </button>
                </div>
              </div>
            ))}
          </div>
        </details>
        {doctors.size > 0 && (
          <details className="companion">
            <summary>Previous doctors ({doctors.size})</summary>
            <div className="stack">
              {[...doctors].map(([name, entries]) => (
                <button key={name} onClick={() => source(entries[0].id)}>
                  {name} ·{" "}
                  {entries.find((e) => e.data.Specialty)?.data.Specialty ||
                    "Latest record"}{" "}
                  · {date(entries[0].date)}
                </button>
              ))}
            </div>
          </details>
        )}
        <input
          type="search"
          placeholder="Search conversations"
          aria-label="Search conversations"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
        <div className="threadList">
          {[...groups].map(([key, items]) => {
            const root = items.at(-1)!.data;
            return (
              items.some(({ data: d }) =>
                [d.title, d.question, d.answer]
                  .join(" ")
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              ) && (
                <button
                  disabled={busy}
                  key={key}
                  className={key === active ? "selected" : ""}
                  onClick={() => choose(key)}
                >
                  <span>{root.title || root.question}</span>
                  <small>
                    {items.length} exchanges · {date(items[0].date)}
                  </small>
                </button>
              )
            );
          })}
        </div>
      </section>
      <section className="panel stack">
        <div className="spread">
          <h3>{title}</h3>
          {first && (
            <div className="row">
              <button disabled={busy} onClick={() => manage("renameChat")}>
                <Pencil size={15} />
                Rename
              </button>
              <button
                disabled={busy}
                className="danger"
                onClick={() => manage("deleteChat")}
              >
                <Trash2 size={15} />
                Delete chat
              </button>
            </div>
          )}
        </div>
        <div ref={log} className="stack patientLog">
          {!first && (
            <>
              <Sparkles className="icon" />
              <h2>What would you like to know?</h2>
              {[
                "Which doctors have I seen and for what reasons?",
                "What changed in my lab results?",
                "Which medicines have I taken?",
                "What follow-ups are recorded?",
              ].map((q) => (
                <button key={q} disabled={busy} onClick={() => ask(q)}>
                  {q}
                </button>
              ))}
            </>
          )}
          {current
            .slice()
            .reverse()
            .map(({ id, data: d }) => (
              <article className="stack" key={id}>
                <strong>{d.question}</strong>
                <p>{d.answer}</p>
                <ContextInfo reply={d} />
                {d.contextInfo?.cached && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      ask("Summarize my medical history", true, true)
                    }
                  >
                    Generate fresh summary
                  </button>
                )}
                <div className="row">
                  {d.recordCount == null && !d.memoryState && (
                    <>
                      <button disabled={busy} onClick={() => review(id)}>
                        Review & remember
                      </button>
                      {d.draft && <small>Suggested · {d.draft.Category}</small>}
                      {d.draft &&
                        related(d.question).map((m) => (
                          <button key={m.id} onClick={() => review(id, m)}>
                            Combine with {date(m.date)} ·{" "}
                            {m.data.Notes.slice(0, 50)}
                          </button>
                        ))}
                    </>
                  )}
                  {d.links?.map((link: string, i: number) =>
                    !versions.has(link) ? (
                      <small key={link}>Source {d.sources[i]} removed</small>
                    ) : d.sourceVersions?.[i] &&
                      versions.get(link) !== d.sourceVersions[i] ? (
                      <small key={link}>
                        Source {d.sources[i]} changed. Ask again for current
                        information.
                      </small>
                    ) : (
                      <button key={link} onClick={() => source(link)}>
                        Source {d.sources[i]}
                        {!d.sourceVersions?.[i] && " · version unknown"}
                      </button>
                    ),
                  )}
                </div>
              </article>
            ))}
        </div>
        {notice}
        {urgentWarning(draft) && (
          <div className="notice danger" role="alert">
            {urgentWarning(draft)}
          </div>
        )}
        <label className="row">
          <input
            type="checkbox"
            checked={recall}
            onChange={(e) => allow(e.target.checked)}
          />
          Use related messages from other chats
        </label>
        {recall && (
          <small>
            Up to eight previous messages you wrote on this profile may be sent
            to Gemini or Groq for context. Private chats are never shared with
            doctors.
          </small>
        )}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            ask(draft);
          }}
        >
          <textarea
            aria-label="Message"
            placeholder={
              first ? "Ask a follow-up…" : "Ask about your medical history…"
            }
            value={draft}
            maxLength={1500}
            disabled={busy}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                ask(draft);
              }
            }}
          />
          <div className="spread">
            <button
              type="button"
              disabled={busy}
              onClick={() => ask("Summarize my medical history", true)}
            >
              Generate summary
            </button>
            <button className="primary" disabled={busy || !draft.trim()}>
              <Send size={16} />
              Send
            </button>
          </div>
        </form>
        {authorized && (
          <button onClick={() => authorize(false)}>
            Withdraw AI permission for this session
          </button>
        )}
        <small>
          Gemini or Groq uses profile details, relevant records, up to eight
          recent exchanges and up to five older questions from this chat.
          Unchanged summaries may be reused for 15 minutes. This AI can miss
          urgent symptoms. For emergencies, contact local emergency services
          immediately. Verify medical decisions with a clinician.
        </small>
      </section>
    </div>
  );
}
