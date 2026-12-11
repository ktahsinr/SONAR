import React from "react";
import { organName, fmtScore, fmtDate } from "../api.js";

// Rendered into the document always, shown only under @media print.
export default function PrintSummary({ study }) {
  return (
    <div className="print-only p-8 text-black">
      <h1 className="text-xl font-bold">S.O.N.A.R. — Study summary</h1>
      <p className="mb-1 text-sm">
        <b>Research prototype. Not for diagnostic use.</b>
      </p>
      <table className="mb-4 text-sm">
        <tbody>
          <tr>
            <td className="pr-4 font-semibold">Patient ID</td>
            <td>{study.patient_id}</td>
          </tr>
          <tr>
            <td className="pr-4 font-semibold">Study date</td>
            <td>{fmtDate(study.created_at)}</td>
          </tr>
          <tr>
            <td className="pr-4 font-semibold">Images</td>
            <td>{study.n_images}</td>
          </tr>
          {study.report_name && (
            <tr>
              <td className="pr-4 font-semibold">Attached report</td>
              <td>{study.report_name} (not read by the model)</td>
            </tr>
          )}
        </tbody>
      </table>

      <table className="w-full border-collapse text-sm" border="1" cellPadding="4">
        <thead>
          <tr>
            <th align="left">#</th>
            <th align="left">File</th>
            <th align="left">Model: organ</th>
            <th align="left">Model: finding</th>
            <th align="left">Model score</th>
            <th align="left">Doctor review</th>
            <th align="left">Notes</th>
          </tr>
        </thead>
        <tbody>
          {study.images.map((im, i) => (
            <tr key={im.id}>
              <td>{i + 1}</td>
              <td>{im.filename}</td>
              <td>{im.status === "done" ? organName(im.organ) : im.status}</td>
              <td>
                {im.status === "done"
                  ? im.finding === "abnormal"
                    ? "ANOMALY"
                    : im.finding || "unparsed"
                  : "—"}
              </td>
              <td>
                {[fmtScore(im.organ_score), fmtScore(im.finding_score)]
                  .filter(Boolean)
                  .join(" / ") || "—"}
              </td>
              <td>{reviewText(im)}</td>
              <td>{im.review_notes || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {study.notes && (
        <p className="mt-4 text-sm">
          <b>Study notes:</b> {study.notes}
        </p>
      )}
      <p className="mt-6 text-xs">
        Predictions by Qwen2.5-VL-7B + LoRA (Track C, BD-USBench). Model scores are
        raw token probabilities, not calibrated confidence. Generated{" "}
        {new Date().toLocaleString()}.
      </p>
    </div>
  );
}

function reviewText(im) {
  const parts = [];
  if (im.organ_agree === 1) parts.push("organ confirmed");
  if (im.organ_agree === 0)
    parts.push(`organ → ${organName(im.organ_correction) || "?"}`);
  if (im.finding_agree === 1) parts.push("finding confirmed");
  if (im.finding_agree === 0)
    parts.push(`finding → ${im.finding_correction || "?"}`);
  return parts.join("; ") || "not reviewed";
}
