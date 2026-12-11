import React, { useCallback, useEffect, useRef, useState } from "react";
import { api, fileUrl, organName, fmtScore, fmtDate } from "../api.js";
import ReviewPanel from "./ReviewPanel.jsx";
import PrintSummary from "./PrintSummary.jsx";

const IMG_STATUS = {
  queued: ["queued", "text-zinc-400"],
  running: ["analyzing…", "text-amber-300 animate-pulse"],
  done: ["done", "text-emerald-300"],
  failed: ["failed", "text-rose-400"],
};

export default function StudyViewer({ studyId, health, onBack }) {
  const [study, setStudy] = useState(null);
  const [sel, setSel] = useState(0);

  const load = useCallback(async () => {
    try {
      setStudy(await api(`/api/studies/${studyId}`));
    } catch {
      /* transient */
    }
  }, [studyId]);

  useEffect(() => {
    load();
  }, [load]);

  // poll while any image is still queued/running
  useEffect(() => {
    if (!study || study.status !== "processing") return;
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [study, load]);

  // keyboard: image navigation
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
      if (!study) return;
      if (e.key === "ArrowLeft") setSel((s) => Math.max(0, s - 1));
      if (e.key === "ArrowRight") setSel((s) => Math.min(study.images.length - 1, s + 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [study]);

  if (!study) {
    return <div className="p-8 text-zinc-500">Loading study…</div>;
  }
  const img = study.images[Math.min(sel, study.images.length - 1)];

  return (
    <>
      <div className="flex h-full min-h-0">
        {/* left: viewer */}
        <div className="flex min-w-0 flex-1 flex-col bg-black">
          <div className="flex items-center gap-3 border-b border-zinc-800 bg-zinc-950 px-4 py-2 text-sm">
            <button onClick={onBack} className="text-zinc-400 hover:text-zinc-100">
              ← Worklist
            </button>
            <span className="font-mono font-semibold text-zinc-100">
              {study.patient_id}
            </span>
            <span className="text-xs text-zinc-500">{fmtDate(study.created_at)}</span>
            {study.anomaly && (
              <span className="rounded bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300">
                ⚑ anomaly
              </span>
            )}
            <span className="ml-auto flex items-center gap-3">
              {study.report_name && (
                <a
                  href={fileUrl(`/api/studies/${study.id}/report/file`)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-sky-400 hover:underline"
                >
                  report: {study.report_name}
                </a>
              )}
              <button
                onClick={() => window.print()}
                className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Print summary
              </button>
            </span>
          </div>

          {img ? <ImageCanvas key={img.id} image={img} /> : null}

          {/* thumbnail strip */}
          <div className="flex gap-2 overflow-x-auto border-t border-zinc-800 bg-zinc-950 p-2">
            {study.images.map((im, i) => {
              const abnormal = im.finding === "abnormal";
              return (
                <button
                  key={im.id}
                  onClick={() => setSel(i)}
                  className={`relative h-16 w-20 shrink-0 overflow-hidden rounded border ${
                    i === sel
                      ? "border-sky-400"
                      : abnormal
                        ? "border-rose-500/60"
                        : "border-zinc-800"
                  }`}
                  title={im.filename}
                >
                  <img
                    src={fileUrl(`/api/images/${im.id}/file`)}
                    alt={im.filename}
                    className="h-full w-full object-cover"
                  />
                  {abnormal && (
                    <span className="absolute right-0.5 top-0.5 rounded bg-rose-600 px-1 text-[9px] font-bold text-white">
                      !
                    </span>
                  )}
                  {im.status !== "done" && (
                    <span className="absolute inset-x-0 bottom-0 bg-black/70 text-center text-[9px] text-zinc-300">
                      {im.status}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* right: predictions + review */}
        <aside className="w-96 shrink-0 overflow-y-auto border-l border-zinc-800 bg-zinc-950 p-4">
          {img && (
            <ImagePanel
              key={img.id}
              image={img}
              index={sel}
              total={study.images.length}
              organClasses={health?.model?.organ_classes || []}
              onSaved={load}
            />
          )}
          <StudyNotes study={study} onSaved={load} />
        </aside>
      </div>
      <PrintSummary study={study} />
    </>
  );
}

/* ------------------------------------------------------------------ canvas */

function ImageCanvas({ image }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [bright, setBright] = useState(100);
  const [contrast, setContrast] = useState(100);
  const dragRef = useRef(null);

  // keyboard zoom
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(8, z * 1.2));
      if (e.key === "-") setZoom((z) => Math.max(0.2, z / 1.2));
      if (e.key === "0") {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        setBright(100);
        setContrast(100);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="relative min-h-0 flex-1 select-none overflow-hidden">
      <div
        className="h-full w-full cursor-grab active:cursor-grabbing"
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => Math.min(8, Math.max(0.2, z * (e.deltaY < 0 ? 1.1 : 0.9))));
        }}
        onMouseDown={(e) => {
          dragRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
        }}
        onMouseMove={(e) => {
          if (dragRef.current)
            setPan({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y });
        }}
        onMouseUp={() => (dragRef.current = null)}
        onMouseLeave={() => (dragRef.current = null)}
        onDoubleClick={() => {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        }}
      >
        <img
          src={fileUrl(`/api/images/${image.id}/file`)}
          alt={image.filename}
          draggable={false}
          className="h-full w-full object-contain"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            filter: `brightness(${bright}%) contrast(${contrast}%)`,
          }}
        />
      </div>

      {/* viewer controls */}
      <div className="absolute bottom-3 left-3 flex items-center gap-4 rounded bg-zinc-900/90 px-3 py-2 font-mono text-[11px] text-zinc-400">
        <span>zoom {zoom.toFixed(1)}×</span>
        <label className="flex items-center gap-1.5">
          B
          <input
            type="range"
            min="30"
            max="250"
            value={bright}
            onChange={(e) => setBright(+e.target.value)}
            className="w-20 accent-sky-500"
          />
        </label>
        <label className="flex items-center gap-1.5">
          C
          <input
            type="range"
            min="30"
            max="250"
            value={contrast}
            onChange={(e) => setContrast(+e.target.value)}
            className="w-20 accent-sky-500"
          />
        </label>
        <button
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
            setBright(100);
            setContrast(100);
          }}
          className="text-zinc-500 hover:text-zinc-200"
        >
          reset
        </button>
      </div>
      <div className="absolute right-3 top-3 rounded bg-zinc-900/80 px-2 py-1 font-mono text-[10px] text-zinc-500">
        wheel: zoom · drag: pan · ←/→: images · 0: reset
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- side panel */

function ImagePanel({ image, index, total, organClasses, onSaved }) {
  const [label, color] = IMG_STATUS[image.status] || ["?", ""];
  const abnormal = image.finding === "abnormal";

  return (
    <div className="mb-5">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-zinc-100">
          Image {index + 1} / {total}
        </h3>
        <span className={`font-mono text-xs ${color}`}>{label}</span>
      </div>
      <p className="mb-3 truncate font-mono text-[11px] text-zinc-600" title={image.filename}>
        {image.filename}
      </p>

      {image.status === "failed" && (
        <div className="mb-3 rounded border border-rose-900 bg-rose-950/40 p-3 text-xs text-rose-300">
          {image.error || "inference failed"}
        </div>
      )}

      {image.status === "done" && (
        <div
          className={`mb-4 rounded-lg border p-3 ${
            abnormal ? "border-rose-700/60 bg-rose-950/30" : "border-zinc-800 bg-zinc-900/60"
          }`}
        >
          <p className="mb-2 text-[10px] uppercase tracking-wider text-zinc-500">
            Model output{" "}
            {image.finding_mode === "zero_shot" && "(finding: zero-shot)"}
            {image.finding_mode === "mock" && "(MOCK)"}
          </p>
          <Row label="Organ">
            <span className="font-medium text-zinc-100">{organName(image.organ)}</span>
            {fmtScore(image.organ_score) && (
              <Score value={fmtScore(image.organ_score)} />
            )}
          </Row>
          <Row label="Finding">
            <span className={`font-semibold ${abnormal ? "text-rose-300" : "text-emerald-300"}`}>
              {image.finding === "abnormal"
                ? "⚑ ANOMALY"
                : image.finding === "normal"
                  ? "normal"
                  : "unparsed"}
            </span>
            {fmtScore(image.finding_score) && (
              <Score value={fmtScore(image.finding_score)} />
            )}
          </Row>
          <details className="mt-2">
            <summary className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-300">
              raw model output
            </summary>
            <pre className="mt-1 whitespace-pre-wrap rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-400">
              organ: {image.organ_raw ?? "—"}{"\n"}finding: {image.finding_raw ?? "—"}
            </pre>
          </details>
        </div>
      )}

      {image.status === "done" && (
        <ReviewPanel image={image} organClasses={organClasses} onSaved={onSaved} />
      )}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex items-center gap-2 py-0.5 text-sm">
      <span className="w-16 text-xs text-zinc-500">{label}</span>
      {children}
    </div>
  );
}

function Score({ value }) {
  return (
    <span className="ml-auto rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
      model score {value}
    </span>
  );
}

function StudyNotes({ study, onSaved }) {
  const [notes, setNotes] = useState(study.notes || "");
  const [saved, setSaved] = useState(false);

  return (
    <div className="border-t border-zinc-800 pt-4">
      <h4 className="mb-2 text-xs uppercase tracking-wider text-zinc-500">Study notes</h4>
      <textarea
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value);
          setSaved(false);
        }}
        rows={3}
        className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm outline-none focus:border-sky-500"
        placeholder="Overall impression…"
      />
      <button
        onClick={async () => {
          await api(`/api/studies/${study.id}/notes`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ notes }),
          });
          setSaved(true);
          onSaved();
        }}
        className="mt-1 rounded bg-zinc-800 px-3 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
      >
        {saved ? "Saved ✓" : "Save notes"}
      </button>
    </div>
  );
}
