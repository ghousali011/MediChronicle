"use client";
import { Activity, X, Download } from "lucide-react";
import { useState, useRef, useEffect, ReactNode } from "react";
export type Data = Record<string, any>;
export async function api(action: string, body: Data = {}, file?: File) {
  const form = new FormData();
  if (file) {
    form.set("body", JSON.stringify(body));
    form.set("file", file);
  }
  const r = await fetch("/api/" + action, {
    signal: action === "heartbeat" ? AbortSignal.timeout(6000) : undefined,
    method: "POST",
    headers: {
      "x-mc": "1",
      ...(!file ? { "Content-Type": "application/json" } : {}),
    },
    body: file ? form : JSON.stringify(body),
  });
  if (r.ok && r.headers.has("Content-Disposition")) {
    download(
      await r.blob(),
      "document." + r.headers.get("Content-Type")?.split("/")[1],
    );
    return;
  }
  const out = await r
    .json()
    .catch(() => ({ error: "Request failed (" + r.status + ")" }));
  if (r.status === 401 && !["me", "login"].includes(action))
    location.replace("/");
  if (!r.ok)
    throw Object.assign(
      Error(
        r.status === 413 ? "Upload too large. Check the file size." : out.error,
      ),
      { status: r.status },
    );
  return out;
}
export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function useTask() {
  const [message, set] = useState(""),
    [busy, wait] = useState(false);
  async function run(fn: () => Promise<unknown>) {
    set("");
    wait(true);
    try {
      await fn();
    } catch (e) {
      set(e instanceof Error ? e.message : "Request failed");
    } finally {
      wait(false);
    }
  }
  return {
    run,
    busy,
    set,
    notice: busy ? (
      <div role="status" className="notice">
        Working…
      </div>
    ) : message ? (
      <div role="alert" className="notice spread">
        {message}
        <button type="button" onClick={() => set("")}>
          <X size={16} />
        </button>
      </div>
    ) : null,
  };
}
export function Logo() {
  return (
    <div className="logo">
      <Activity />
      <span>
        Medi<span>Chronicle</span>
      </span>
    </div>
  );
}
export function Trace() {
  return (
    <svg className="trace" viewBox="0 0 500 200" fill="none" aria-hidden>
      <g stroke="#7ce2cf">
        {[45, 72, 99, 126].map((r) => (
          <circle key={r} cx="275" cy="100" r={r} opacity=".22" />
        ))}
        <path
          strokeWidth="3"
          strokeLinejoin="round"
          d="M0 110H125L149 88L172 110H213L235 136L267 26L294 173L321 88L336 110H390L412 89L432 110H500"
        />
        <circle cx="267" cy="26" r="6" fill="#8dffde" />
      </g>
    </svg>
  );
}
export function Modal({
  children,
  hidden = false,
  close,
}: {
  children: ReactNode;
  hidden?: boolean;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (hidden) ref.current?.close();
    else ref.current?.showModal();
  }, [hidden]);
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <button aria-label="Close" className="float-right" onClick={close}>
        <X size={18} />
      </button>
      {children}
    </dialog>
  );
}
export function Details({ data }: { data: Data }) {
  return (
    <div className="grid2">
      {Object.entries(data)
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <p>{String(v)}</p>
          </div>
        ))}
    </div>
  );
}
export const date = (v: string) =>
  new Date(v).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
export function RecordCard({ e, children }: { e: Data; children?: ReactNode }) {
  const summary =
    e.data.Doctor ||
    e.data.Laboratory ||
    e.items?.[0]?.name ||
    Object.values(e.data).find(Boolean);
  const details = { ...e.data };
  if (e.items?.length) {
    delete details[e.kind === "Lab" ? "Results" : "Medicines"];
    delete details["Medicine use"];
  }
  return (
    <article className="panel stack" id={"source-" + (e.source ?? e.id)}>
      <div className="spread">
        <h3>
          {e.source ? "[" + e.source + "] " : ""}
          {e.kind} · {String(summary || "").slice(0, 120)}
        </h3>
        <span className="badge">
          {e.status === "manual"
            ? "Patient reported"
            : e.status === "verified"
              ? "Patient verified"
              : e.status}
        </span>
      </div>
      <small>{date(e.date)}</small>
      {e.visitSource && <small>Linked visit · Source {e.visitSource}</small>}
      <Details data={details} />
      {e.items?.map((row: Data, index: number) => {
        const { name, use, ...rest } = row;
        return (
          <section className="line stack" key={index}>
            <div className="spread">
              <strong>{name}</strong>
              {use && <span className="badge">{use}</span>}
            </div>
            <Details
              data={Object.fromEntries(
                Object.entries(rest).map(([k, v]) => [
                  k[0].toUpperCase() + k.slice(1),
                  v,
                ]),
              )}
            />
          </section>
        );
      })}
      <div className="row">{children}</div>
    </article>
  );
}
