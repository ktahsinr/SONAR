import React, { useRef, useState } from "react";
import { getToken } from "../api.js";

export default function NewStudy({ onCreated }) {
  const [patientId, setPatientId] = useState("");
  const [files, setFiles] = useState([]);
  const [report, setReport] = useState(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(null); // 0..100 while uploading
  const inputRef = useRef(null);

  const addFiles = (list) => {
    const imgs = [...list].filter((f) => /\.(jpe?g|png)$/i.test(f.name));
    if (imgs.length < list.length)
      setError("Some files were skipped — JPG/PNG only.");
    setFiles((cur) => [...cur, ...imgs]);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(patientId.trim())) {
      setError("Patient ID must be letters/digits/_/- (e.g. P001). No names.");
      return;
    }
    if (files.length === 0) {
      setError("Add at least one JPG/PNG image.");
      return;
    }
    const form = new FormData();
    form.append("patient_id", patientId.trim());
    files.forEach((f) => form.append("images", f));
    if (report) form.append("report", report);

    // XMLHttpRequest for real upload progress
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/studies");
    xhr.setRequestHeader("Authorization", `Bearer ${getToken()}`);
    xhr.upload.onprogress = (ev) =>
      ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
    xhr.onload = () => {
      setProgress(null);
      if (xhr.status === 201) {
        onCreated(JSON.parse(xhr.responseText).id);
      } else {
        let detail = `upload failed (${xhr.status})`;
        try {
          detail = JSON.parse(xhr.responseText).detail || detail;
        } catch { /* keep default */ }
        setError(detail);
      }
    };
    xhr.onerror = () => {
      setProgress(null);
      setError("upload failed — is the server reachable?");
    };
    setProgress(0);
    xhr.send(form);
  };

  return (
    <div className="mx-auto max-w-2xl p-5">
      <h2 className="mb-4 text-lg font-semibold text-zinc-100">New study</h2>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs uppercase tracking-wider text-zinc-500">
            Patient ID
          </label>
          <input
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
            placeholder="P001"
            className="w-48 rounded border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-sm outline-none focus:border-sky-500"
          />
          <p className="mt-1 text-[11px] text-zinc-600">
            Use an anonymous ID — never a patient name.
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            addFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`cursor-pointer rounded-lg border-2 border-dashed p-8 text-center text-sm transition-colors ${
            drag
              ? "border-sky-500 bg-sky-500/5 text-sky-300"
              : "border-zinc-700 text-zinc-500 hover:border-zinc-500"
          }`}
        >
          Drag &amp; drop ultrasound images here, or click to browse
          <br />
          <span className="text-xs text-zinc-600">JPG / PNG</span>
          <input
            ref={inputRef}
            type="file"
            accept=".jpg,.jpeg,.png"
            multiple
            hidden
            onChange={(e) => addFiles(e.target.files)}
          />
        </div>

        {files.length > 0 && (
          <ul className="space-y-1 text-sm">
            {files.map((f, i) => (
              <li
                key={i}
                className="flex items-center justify-between rounded bg-zinc-900 px-3 py-1.5"
              >
                <span className="truncate font-mono text-xs text-zinc-300">{f.name}</span>
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  className="ml-3 text-xs text-zinc-500 hover:text-rose-400"
                >
                  remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <div>
          <label className="mb-1 block text-xs uppercase tracking-wider text-zinc-500">
            Report (optional, PDF/TXT — stored for reference; the model does not read it)
          </label>
          <input
            type="file"
            accept=".pdf,.txt"
            onChange={(e) => setReport(e.target.files[0] || null)}
            className="text-sm text-zinc-400 file:mr-3 file:rounded file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-zinc-300"
          />
        </div>

        {error && <p className="text-sm text-rose-400">{error}</p>}

        {progress !== null ? (
          <div>
            <div className="h-2 w-full overflow-hidden rounded bg-zinc-800">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-zinc-500">Uploading… {progress}%</p>
          </div>
        ) : (
          <button className="rounded bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500">
            Upload &amp; analyze {files.length > 0 && `(${files.length} image${files.length > 1 ? "s" : ""})`}
          </button>
        )}
      </form>
    </div>
  );
}
