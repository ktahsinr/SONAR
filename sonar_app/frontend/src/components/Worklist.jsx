import React, { useEffect, useState } from "react";
import { api, fmtDate } from "../api.js";

const STATUS_BADGE = {
  processing: "bg-amber-500/15 text-amber-300",
  complete: "bg-emerald-500/15 text-emerald-300",
  attention: "bg-rose-500/15 text-rose-300",
};

export default function Worklist({ onOpen }) {
  const [studies, setStudies] = useState(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all"); // all | anomaly | processing

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const rows = await api(`/api/studies?q=${encodeURIComponent(q)}`);
        if (alive) setStudies(rows);
      } catch {
        /* status bar surfaces connectivity */
      }
    };
    load();
    const id = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [q]);

  const rows = (studies || []).filter((s) =>
    filter === "anomaly" ? s.anomaly : filter === "processing" ? s.status === "processing" : true
  );

  return (
    <div className="mx-auto max-w-5xl p-5">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="text-lg font-semibold text-zinc-100">Worklist</h2>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search patient ID…"
          className="ml-auto w-56 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm outline-none focus:border-sky-500"
        />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm"
        >
          <option value="all">All</option>
          <option value="anomaly">Anomalies</option>
          <option value="processing">Processing</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-900 text-left text-xs uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-2">Patient</th>
              <th className="px-4 py-2">Date</th>
              <th className="px-4 py-2">Images</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Anomaly</th>
              <th className="px-4 py-2">Report</th>
            </tr>
          </thead>
          <tbody>
            {studies === null && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                  Loading…
                </td>
              </tr>
            )}
            {studies !== null && rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                  No studies yet — create one under “New study”.
                </td>
              </tr>
            )}
            {rows.map((s) => (
              <tr
                key={s.id}
                onClick={() => onOpen(s.id)}
                className="cursor-pointer border-t border-zinc-800/70 hover:bg-zinc-900/70"
              >
                <td className="px-4 py-2.5 font-mono font-medium text-zinc-100">
                  {s.patient_id}
                </td>
                <td className="px-4 py-2.5 text-zinc-400">{fmtDate(s.created_at)}</td>
                <td className="px-4 py-2.5 text-zinc-400">
                  {s.n_done}/{s.n_images}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[s.status] || ""}`}
                  >
                    {s.status}
                  </span>
                </td>
                <td className="px-4 py-2.5">
                  {s.anomaly ? (
                    <span className="rounded bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300">
                      ⚑ anomaly
                    </span>
                  ) : (
                    <span className="text-xs text-zinc-600">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-xs text-zinc-500">
                  {s.report_name ? "attached" : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
