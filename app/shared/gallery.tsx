import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Data } from "../ui";
import "./gallery.css";

const pdf = (e: Data) => e.mime === "application/pdf";
const title = (e: Data) =>
  [
    e.kind,
    e.data.Doctor || e.data.Laboratory || e.data.Title,
    e.date.slice(0, 10),
  ]
    .filter(Boolean)
    .join(" · ");

async function file(
  view: Data,
  e: Data,
  signal: AbortSignal,
  thumbnail = false,
) {
  const response = await fetch("/api/sharedFile", {
    method: "POST",
    signal,
    cache: "no-store",
    headers: { "Content-Type": "application/json", "x-mc": "1" },
    body: JSON.stringify({
      token: view.token,
      snapshot: view.snapshot,
      ref: e.ref,
      thumbnail,
    }),
  });
  if (!response.ok) throw Error();
  const blob = await response.blob();
  if (
    blob.type !== e.mime &&
    !(thumbnail && !pdf(e) && blob.type === "image/webp")
  )
    throw Error();
  return blob;
}

async function cover(blob: Blob, signal: AbortSignal) {
  const lib = await import("pdfjs-dist");
  lib.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const task = lib.getDocument({
    data: await blob.arrayBuffer(),
    disableFontFace: true,
    useWasm: false,
    maxImageSize: 25000000,
  });
  const stop = () => void task.destroy();
  task.onPassword = stop;
  signal.addEventListener("abort", stop);
  try {
    const doc = await task.promise,
      page = await doc.getPage(1);
    const size = page.getViewport({ scale: 1 }),
      viewport = page.getViewport({
        scale: 420 / Math.max(size.width, size.height),
      });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject()), "image/webp"),
    );
  } finally {
    signal.removeEventListener("abort", stop);
    await task.destroy();
  }
}

// Share previews between the grid and filmstrip for this mounted gallery only.
function previews(view: Data) {
  const controller = new AbortController(),
    signal = controller.signal;
  const cache = new Map<string, Promise<string>>(),
    queue: Array<() => void> = [];
  // Reserve capacity under the API limit for heartbeats and original files.
  const starts: number[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = 0;
  function pump() {
    while (active < 3 && queue.length && !signal.aborted) {
      const now = Date.now();
      while (starts.length && starts[0] <= now - 60000) starts.shift();
      if (starts.length >= 70) {
        if (!timer)
          timer = setTimeout(
            () => {
              timer = undefined;
              pump();
            },
            starts[0] + 60001 - now,
          );
        return;
      }
      starts.push(now);
      active++;
      queue.shift()!();
    }
  }
  return {
    get(e: Data) {
      const saved = cache.get(e.ref);
      if (saved) return saved;
      const request = new Promise<string>((resolve) => {
        queue.push(() => {
          file(view, e, signal, true)
            .then((b) => (pdf(e) ? cover(b, signal) : b))
            .then((b) => resolve(signal.aborted ? "" : URL.createObjectURL(b)))
            .catch(() => resolve(""))
            .finally(() => {
              active--;
              pump();
            });
        });
        pump();
      });
      cache.set(e.ref, request);
      return request;
    },
    dispose() {
      clearTimeout(timer);
      controller.abort();
      queue.length = 0;
      cache.forEach((p) => void p.then((url) => URL.revokeObjectURL(url)));
      cache.clear();
    },
  };
}
type Cache = ReturnType<typeof previews>;
function Thumb({ entry, cache }: { entry: Data; cache: Cache }) {
  const box = useRef<HTMLSpanElement>(null),
    [src, set] = useState<string>();
  useEffect(() => {
    let live = true;
    const observer = new IntersectionObserver(([item]) => {
      if (item.isIntersecting) {
        observer.disconnect();
        cache.get(entry).then((url) => {
          if (live) set(url);
        });
      }
    });
    observer.observe(box.current!);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [entry, cache]);
  return (
    <span className="mcPreview" ref={box}>
      {src ? (
        <img src={src} alt="" onError={() => set("")} />
      ) : src === undefined ? (
        "…"
      ) : (
        "Open file"
      )}
      {pdf(entry) && <b>PDF</b>}
    </span>
  );
}

export function Gallery({
  view,
  matches,
}: {
  view: Data;
  matches: (e: Data, q: string) => boolean;
}) {
  const [cache, setCache] = useState<Cache>(),
    [kind, filter] = useState("All"),
    [query, search] = useState(""),
    [from, start] = useState(""),
    [to, end] = useState(""),
    [old, sort] = useState(false),
    [layout, resize] = useState("Small"),
    [selected, select] = useState<Data>(),
    [error, warn] = useState("");
  const pending = useRef(new Set<AbortController>());
  useEffect(() => {
    const c = previews(view),
      requests = pending.current;
    setCache(c);
    return () => {
      c.dispose();
      requests.forEach((r) => r.abort());
    };
  }, [view]);
  const files = (view.records as Data[]).filter(
    (e) =>
      e.mime &&
      (kind === "All" || kind === e.kind) &&
      matches(e, query) &&
      (!from || e.date.slice(0, 10) >= from) &&
      (!to || e.date.slice(0, 10) <= to),
  );
  if (old) files.reverse();
  const months = new Map<string, Data[]>();
  for (const e of files) {
    const m = e.date.slice(0, 7);
    if (!months.has(m)) months.set(m, []);
    months.get(m)!.push(e);
  }
  async function open(e: Data) {
    warn("");
    if (!pdf(e)) {
      select(e);
      return;
    }
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      warn("Allow new tabs to open PDFs.");
      return;
    }
    tab.opener = null;
    tab.document.body.textContent = "Opening PDF…";
    const request = new AbortController();
    pending.current.add(request);
    try {
      const blob = await file(view, e, request.signal);
      request.signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      tab.location.replace(url);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      tab.close();
      warn("Unable to open PDF. Check your access and try again.");
    } finally {
      pending.current.delete(request);
    }
  }
  if (!cache) return null;
  return (
    <section className="panel stack mcGallery">
      <h2>Document gallery · {files.length}</h2>
      <div className="mcFilters">
        <label>
          Search documents
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          Record type
          <select value={kind} onChange={(e) => filter(e.target.value)}>
            <option>All</option>
            {Array.from(
              new Set<string>(
                view.records
                  .filter((e: Data) => e.mime)
                  .map((e: Data) => e.kind),
              ),
            ).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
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
          <input type="date" value={to} onChange={(e) => end(e.target.value)} />
        </label>
        <label>
          View
          <select value={layout} onChange={(e) => resize(e.target.value)}>
            <option>Small</option>
            <option>Large</option>
            <option>List</option>
          </select>
        </label>
        <button onClick={() => sort(!old)}>
          {old ? "Oldest first" : "Newest first"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!files.length && <p>No documents match your filters.</p>}
      {[...months].map(([month, entries]) => (
        <div key={month}>
          <h3>
            {new Date(month + "-01T00:00Z").toLocaleDateString("en", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })}
          </h3>
          <div className={"mcTiles mc" + layout}>
            {entries.map((e) => (
              <button key={e.ref} onClick={() => open(e)}>
                <Thumb entry={e} cache={cache} />
                {title(e)}
              </button>
            ))}
          </div>
        </div>
      ))}
      {selected && (
        <Viewer
          view={view}
          cache={cache}
          images={files.filter((e) => !pdf(e))}
          current={selected}
          select={select}
        />
      )}
    </section>
  );
}

type Move = (step: number) => void;
function Scan({ view, entry, move }: { view: Data; entry: Data; move: Move }) {
  const [url, set] = useState(""),
    [angle, rotate] = useState(0),
    [scale, zoom] = useState(1),
    [pos, pan] = useState([0, 0]);
  const points = useRef(new Map<number, number[]>()),
    origin = useRef(0);
  useEffect(() => {
    const c = new AbortController();
    let src = "";
    file(view, entry, c.signal)
      .then((b) => {
        if (!c.signal.aborted) set((src = URL.createObjectURL(b)));
      })
      .catch(() => set("failed"));
    return () => {
      c.abort();
      URL.revokeObjectURL(src);
    };
  }, [view, entry]);
  function adjust(n: number) {
    zoom(Math.max(1, Math.min(6, n)));
    if (n <= 1) pan([0, 0]);
  }
  const distance = () => {
    const [a, b] = [...points.current.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
  };
  return (
    <div className="mcScan">
      <div className="mcTools">
        <button aria-label="Zoom out" onClick={() => adjust(scale / 1.4)}>
          <ZoomOut />
        </button>
        <button
          onClick={() => {
            adjust(1);
            rotate(0);
          }}
        >
          Fit
        </button>
        <button aria-label="Zoom in" onClick={() => adjust(scale * 1.4)}>
          <ZoomIn />
        </button>
        <button aria-label="Rotate" onClick={() => rotate(angle + 90)}>
          <RotateCw />
        </button>
        {url && url !== "failed" && (
          <a
            href={url}
            download={"record-" + entry.source + "." + entry.mime.split("/")[1]}
          >
            Download
          </a>
        )}
      </div>
      <div
        className="mcSurface"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          points.current.set(e.pointerId, [e.clientX, e.clientY]);
          origin.current = points.current.size === 1 ? e.clientX : NaN;
        }}
        onPointerMove={(e) => {
          const p = points.current,
            prev = p.get(e.pointerId);
          if (!prev) return;
          const before = p.size === 2 ? distance() : 1;
          p.set(e.pointerId, [e.clientX, e.clientY]);
          if (p.size === 2) adjust((scale * distance()) / before);
          else if (scale > 1)
            pan(([x, y]) => [x + e.clientX - prev[0], y + e.clientY - prev[1]]);
        }}
        onPointerCancel={() => points.current.clear()}
        onPointerUp={(e) => {
          if (
            points.current.delete(e.pointerId) &&
            scale === 1 &&
            Math.abs(e.clientX - origin.current) > 60
          )
            move(e.clientX < origin.current ? 1 : -1);
        }}
      >
        {url && url !== "failed" ? (
          <img
            draggable={false}
            alt={title(entry)}
            src={url}
            style={{
              transform:
                "translate(" +
                pos[0] +
                "px," +
                pos[1] +
                "px) scale(" +
                scale +
                ") rotate(" +
                angle +
                "deg)",
            }}
            onError={() => set("failed")}
          />
        ) : url ? (
          "Original unavailable"
        ) : (
          "Loading original…"
        )}
      </div>
      <span>{title(entry)}</span>
    </div>
  );
}

function Viewer({
  view,
  images,
  current,
  select,
  cache,
}: {
  view: Data;
  images: Data[];
  current: Data;
  select: (e?: Data) => void;
  cache: Cache;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [pin, compare] = useState<Data>();
  const index = images.indexOf(current);
  function move(step: number) {
    let i = (index + step + images.length) % images.length;
    if (images[i] === pin) i = (i + step + images.length) % images.length;
    select(images[i]);
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const previous = document.fullscreenElement;
    return () => {
      el.close();
      if (!previous && document.fullscreenElement === document.documentElement)
        void document.exitFullscreen();
    };
  }, []);
  useEffect(() => {
    for (const i of [index - 1, index + 1])
      if (images[i]) void cache.get(images[i]);
    dialog.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  return (
    <dialog
      className="mcViewer"
      aria-label="Image viewer"
      ref={dialog}
      onCancel={() => select()}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") move(-1);
        if (e.key === "ArrowRight") move(1);
      }}
    >
      <div className="mcTools">
        <button aria-label="Previous image" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
        {index + 1} / {images.length}
        <button aria-label="Next image" onClick={() => move(1)}>
          <ChevronRight />
        </button>
        {images.length > 1 && (
          <button
            onClick={() => {
              if (pin) compare(undefined);
              else {
                compare(current);
                move(1);
              }
            }}
          >
            {pin ? "End comparison" : "Compare"}
          </button>
        )}
        {document.fullscreenEnabled && (
          <button
            aria-label="Toggle fullscreen"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void document.documentElement.requestFullscreen();
            }}
          >
            <Maximize />
          </button>
        )}
        <button aria-label="Close viewer" onClick={() => select()}>
          <X />
        </button>
      </div>
      <div className="mcPanes">
        {pin && <Scan key={pin.ref} view={view} entry={pin} move={move} />}
        <Scan key={current.ref} view={view} entry={current} move={move} />
      </div>
      <details>
        <summary>Record details</summary>
        {Object.entries(current.data).map(([k, v]) => (
          <p key={k}>
            {k} · {String(v)}
          </p>
        ))}
      </details>
      <div className="mcStrip">
        {images.map((e, i) => (
          <button
            key={e.ref}
            disabled={pin === e}
            aria-current={current === e}
            aria-label={"Image " + (i + 1)}
            onClick={() => select(e)}
          >
            <Thumb cache={cache} entry={e} />
          </button>
        ))}
      </div>
    </dialog>
  );
}
