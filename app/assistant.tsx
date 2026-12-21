import { useState, useRef, useEffect } from "react";
import { Plus, Send, Sparkles, Trash2, Pencil } from "lucide-react";
import { api, Data, date, useTask } from "./ui";

export default function Assistant({
  profileId,
  chats,
  reload,
  source,
}: {
  profileId: string;
  chats: Data[];
  reload: () => Promise<void>;
  source: (id: string) => void;
}) {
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
  function ask(question: string, summary = false) {
    if (busy || !question.trim()) return;
    run(async () => {
      const reply = await api("ask", {
        profileId,
        thread: active || undefined,
        question,
        summary,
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
                <div className="row">
                  {d.links?.map((link: string, i: number) => (
                    <button key={link} onClick={() => source(link)}>
                      Source {d.sources[i]}
                    </button>
                  ))}
                </div>
              </article>
            ))}
        </div>
        {notice}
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
        <small>
          Gemini or Groq uses this profile’s health history and up to eight
          recent exchanges in this chat. Check answers against the originals. AI
          does not provide medical advice.
        </small>
      </section>
    </div>
  );
}
