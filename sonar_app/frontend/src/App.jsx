import React, { useCallback, useEffect, useState } from "react";
import { api, getToken, setToken, clearToken } from "./api.js";
import Worklist from "./components/Worklist.jsx";
import NewStudy from "./components/NewStudy.jsx";
import StudyViewer from "./components/StudyViewer.jsx";
import StatusBar from "./components/StatusBar.jsx";

export default function App() {
  const [authed, setAuthed] = useState(null); // null = checking
  const [health, setHealth] = useState(null);
  const [view, setView] = useState({ name: "worklist" }); // worklist | new | study

  const checkHealth = useCallback(async () => {
    if (!getToken()) {
      setAuthed(false);
      return;
    }
    try {
      const h = await api("/api/health");
      setHealth(h);
      setAuthed(true);
    } catch (e) {
      if (e.unauthorized) setAuthed(false);
    }
  }, []);

  useEffect(() => {
    checkHealth();
    const id = setInterval(checkHealth, 10000);
    return () => clearInterval(id);
  }, [checkHealth]);

  if (authed === null) {
    return (
      <div className="app-shell flex h-full items-center justify-center text-zinc-500">
        Connecting…
      </div>
    );
  }
  if (!authed) {
    return <TokenGate onSubmit={checkHealth} />;
  }

  return (
    <div className="app-shell flex h-full flex-col">
      <Banner />
      <header className="flex items-center gap-6 border-b border-zinc-800 bg-zinc-900/60 px-5 py-2.5">
        <h1 className="font-mono text-sm font-semibold tracking-[0.25em] text-sky-400">
          S.O.N.A.R.
        </h1>
        <nav className="flex gap-1 text-sm">
          <NavBtn
            active={view.name === "worklist"}
            onClick={() => setView({ name: "worklist" })}
          >
            Worklist
          </NavBtn>
          <NavBtn active={view.name === "new"} onClick={() => setView({ name: "new" })}>
            New study
          </NavBtn>
        </nav>
        <div className="ml-auto">
          <button
            className="text-xs text-zinc-500 hover:text-zinc-300"
            onClick={() => {
              clearToken();
              setAuthed(false);
            }}
          >
            Change token
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-auto">
        {view.name === "worklist" && (
          <Worklist onOpen={(id) => setView({ name: "study", id })} />
        )}
        {view.name === "new" && (
          <NewStudy onCreated={(id) => setView({ name: "study", id })} />
        )}
        {view.name === "study" && (
          <StudyViewer
            studyId={view.id}
            health={health}
            onBack={() => setView({ name: "worklist" })}
          />
        )}
      </main>

      <StatusBar health={health} />
    </div>
  );
}

function NavBtn({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className={`rounded px-3 py-1 ${
        active
          ? "bg-sky-500/15 text-sky-300"
          : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

function Banner() {
  return (
    <div className="border-b border-amber-900/50 bg-amber-950/60 px-5 py-1 text-center text-[11px] font-medium tracking-wide text-amber-400">
      Research prototype. Not for diagnostic use.
    </div>
  );
}

function TokenGate({ onSubmit }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setToken(value);
    try {
      await api("/api/health");
      onSubmit();
    } catch {
      setError("Token rejected — copy it from the Kaggle notebook output.");
    }
  };

  return (
    <div className="app-shell flex h-full items-center justify-center">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-lg border border-zinc-800 bg-zinc-900 p-6"
      >
        <h1 className="mb-1 font-mono text-sm font-semibold tracking-[0.25em] text-sky-400">
          S.O.N.A.R.
        </h1>
        <p className="mb-4 text-xs text-zinc-500">
          Paste the access token printed by the launch notebook.
        </p>
        <input
          autoFocus
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="access token"
          className="mb-3 w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm outline-none focus:border-sky-500"
        />
        {error && <p className="mb-3 text-xs text-rose-400">{error}</p>}
        <button className="w-full rounded bg-sky-600 py-2 text-sm font-medium text-white hover:bg-sky-500">
          Connect
        </button>
      </form>
    </div>
  );
}
