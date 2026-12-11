import React from "react";

const MODEL_LABEL = {
  ready: ["Model ready", "bg-emerald-500"],
  loading: ["Model loading…", "bg-amber-400 animate-pulse"],
  not_loaded: ["Model not loaded", "bg-zinc-500"],
  failed: ["Model FAILED", "bg-rose-500"],
  mock: ["MOCK mode — fake predictions", "bg-violet-500"],
};

export default function StatusBar({ health }) {
  const model = health?.model;
  const [label, dot] = MODEL_LABEL[model?.status] || ["…", "bg-zinc-600"];
  const gpu = health?.gpu;

  return (
    <footer className="flex items-center gap-6 border-t border-zinc-800 bg-zinc-900/80 px-5 py-1.5 font-mono text-[11px] text-zinc-400">
      <span className="flex items-center gap-2">
        <span className={`inline-block h-2 w-2 rounded-full ${dot}`} />
        {label}
        {model?.status === "failed" && model.error && (
          <span className="max-w-md truncate text-rose-400" title={model.error}>
            {model.error}
          </span>
        )}
      </span>
      {model?.status === "ready" && (
        <span className="text-zinc-500">
          finding: {model.finding_mode === "lora" ? "Task 2a LoRA" : "zero-shot"}
        </span>
      )}
      <span>
        GPU:{" "}
        {gpu
          ? `${gpu.name} — ${gpu.mem_used_gb} / ${gpu.mem_total_gb} GB`
          : "none"}
      </span>
      <span>queue: {health?.queue_length ?? "—"}</span>
      <span className="ml-auto text-zinc-600">
        S.O.N.A.R. research prototype
      </span>
    </footer>
  );
}
