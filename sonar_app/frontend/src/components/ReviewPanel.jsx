import React, { useState } from "react";
import { api, organName } from "../api.js";

// Doctor review — saved separately from the model output, never overwriting it.
export default function ReviewPanel({ image, organClasses, onSaved }) {
  const [organAgree, setOrganAgree] = useState(
    image.organ_agree == null ? null : !!image.organ_agree
  );
  const [organCorrection, setOrganCorrection] = useState(image.organ_correction || "");
  const [findingAgree, setFindingAgree] = useState(
    image.finding_agree == null ? null : !!image.finding_agree
  );
  const [findingCorrection, setFindingCorrection] = useState(
    image.finding_correction || ""
  );
  const [notes, setNotes] = useState(image.review_notes || "");
  const [state, setState] = useState("idle"); // idle | saving | saved | error

  const save = async () => {
    setState("saving");
    try {
      await api(`/api/images/${image.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organ_agree: organAgree,
          organ_correction: organAgree === false ? organCorrection || null : null,
          finding_agree: findingAgree,
          finding_correction: findingAgree === false ? findingCorrection || null : null,
          notes,
        }),
      });
      setState("saved");
      onSaved();
    } catch {
      setState("error");
    }
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
      <p className="mb-2 text-[10px] uppercase tracking-wider text-zinc-500">
        Doctor review
      </p>

      <ReviewRow
        label={`Organ: ${organName(image.organ)}`}
        agree={organAgree}
        onAgree={(v) => setOrganAgree(v)}
      >
        {organAgree === false && (
          <select
            value={organCorrection}
            onChange={(e) => setOrganCorrection(e.target.value)}
            className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs"
          >
            <option value="">— correct organ —</option>
            {organClasses.map((c) => (
              <option key={c} value={c}>
                {organName(c)}
              </option>
            ))}
          </select>
        )}
      </ReviewRow>

      <ReviewRow
        label={`Finding: ${image.finding || "unparsed"}`}
        agree={findingAgree}
        onAgree={(v) => setFindingAgree(v)}
      >
        {findingAgree === false && (
          <select
            value={findingCorrection}
            onChange={(e) => setFindingCorrection(e.target.value)}
            className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs"
          >
            <option value="">— correct finding —</option>
            <option value="normal">normal</option>
            <option value="abnormal">abnormal</option>
          </select>
        )}
      </ReviewRow>

      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={2}
        placeholder="Notes for this image…"
        className="mt-2 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs outline-none focus:border-sky-500"
      />

      <div className="mt-2 flex items-center gap-3">
        <button
          onClick={save}
          disabled={state === "saving"}
          className="rounded bg-sky-600 px-3 py-1 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
        >
          {state === "saving" ? "Saving…" : "Save review"}
        </button>
        {state === "saved" && <span className="text-xs text-emerald-400">saved ✓</span>}
        {state === "error" && <span className="text-xs text-rose-400">save failed</span>}
        {image.reviewed_at && state === "idle" && (
          <span className="text-[10px] text-zinc-600">previously reviewed</span>
        )}
      </div>
    </div>
  );
}

function ReviewRow({ label, agree, onAgree, children }) {
  return (
    <div className="mb-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="flex-1 truncate text-zinc-300">{label}</span>
        <button
          onClick={() => onAgree(agree === true ? null : true)}
          className={`rounded px-2 py-0.5 ${
            agree === true
              ? "bg-emerald-500/20 text-emerald-300"
              : "bg-zinc-800 text-zinc-500 hover:text-zinc-300"
          }`}
        >
          ✓ confirm
        </button>
        <button
          onClick={() => onAgree(agree === false ? null : false)}
          className={`rounded px-2 py-0.5 ${
            agree === false
              ? "bg-rose-500/20 text-rose-300"
              : "bg-zinc-800 text-zinc-500 hover:text-zinc-300"
          }`}
        >
          ✗ correct
        </button>
      </div>
      {children}
    </div>
  );
}
