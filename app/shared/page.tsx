"use client";
import { useEffect, useState } from "react";
import { api, Data, Logo, RecordCard, Details, useTask } from "../ui";
export default function Shared() {
  const [view, set] = useState<Data>(),
    [seconds, tick] = useState(0),
    [overview, setOverview] = useState<Data>(),
    [answer, reply] = useState<Data>();
  const { run, notice, busy } = useTask();
  useEffect(() => {
    const token = location.hash.slice(1);
    let alive = true,
      timer: ReturnType<typeof setInterval>;
    function stop() {
      alive = false;
      clearInterval(timer);
      set({ error: true });
      reply(undefined);
      setOverview(undefined);
    }
    api("shared", { token })
      .then((r) => {
        if (!alive) return;
        const update = () => {
          const left = Math.ceil((+new Date(r.expires) - Date.now()) / 1000);
          if (left <= 0) stop();
          else tick(left);
        };
        set(r);
        update();
        let count = 0;
        timer = setInterval(() => {
          update();
          if (++count % 5 === 0) api("heartbeat", { token }).catch(stop);
        }, 1000);
      })
      .catch(stop);
    window.addEventListener("pagehide", stop);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("pagehide", stop);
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
  const has = (s: string) => view.scope.includes(s);
  return (
    <main className="stack max-w-3xl">
      <div className="spread">
        <Logo />
        <span className="badge">
          Read only • {Math.floor(seconds / 60)}m {seconds % 60}s left
        </span>
      </div>
      <h1>{view.data.Name || "Shared history"}</h1>
      <Details data={view.data} />
      {notice}
      {(has("Questions") || has("Summary")) && (
        <form
          className="stack panel"
          onSubmit={(e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget));
            const summary =
              (e.nativeEvent as SubmitEvent).submitter?.id === "summary";
            run(async () =>
              (summary ? setOverview : reply)(
                await api("sharedAsk", {
                  token: location.hash.slice(1),
                  ...data,
                  ...(!summary ? { specialty: null } : {}),
                  summary,
                }),
              ),
            );
          }}
        >
          <h3>Gemini with Groq fallback • Selected records only</h3>
          {has("Questions") && (
            <>
              <input
                name="question"
                placeholder="Ask about a specific medicine, symptom or test"
              />
              <button disabled={busy}>Ask AI</button>
            </>
          )}
          {has("Summary") && (
            <>
              <select name="specialty">
                {[
                  "General physician",
                  "Cardiology",
                  "Dermatology",
                  "Medication",
                  "Laboratory",
                  "Full history",
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button id="summary" disabled={busy}>
                Generate one overview of all {view.records.length} shared
                records
              </button>
            </>
          )}
          {[overview, answer].map(
            (item, index) =>
              item && (
                <section className="stack" key={index}>
                  <strong>
                    {index === 0
                      ? "Clinical overview • " +
                        item.recordCount +
                        " shared records"
                      : item.question}
                  </strong>
                  <p>{item.answer}</p>
                  <div className="row">
                    {item.sources.map((n: number) => (
                      <a
                        key={n}
                        href={"#source-" + n}
                        onClick={(e) => {
                          e.preventDefault();
                          document
                            .getElementById("source-" + n)
                            ?.scrollIntoView();
                        }}
                      >
                        Source {n}
                      </a>
                    ))}
                  </div>
                </section>
              ),
          )}
          <small>AI output may contain errors. Check original records.</small>
        </form>
      )}
      {view.records.map((e: Data) => (
        <RecordCard key={e.ref} e={e}>
          {e.mime && (
            <button
              onClick={() =>
                run(() =>
                  api("sharedFile", {
                    ref: e.ref,
                    token: location.hash.slice(1),
                  }),
                )
              }
            >
              Download original
            </button>
          )}
        </RecordCard>
      ))}
    </main>
  );
}
