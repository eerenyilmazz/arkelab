import { msg } from "./i18n.mjs";
import React, { useEffect, useState } from "react";
export function TerminalJobs({ project, call, update, embedded = false }) {
  const [jobs, setJobs] = useState(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false,
      pending = false;
    setJobs(null);
    const refresh = async () => {
      if (!project || pending) return;
      pending = true;
      try {
        const result = await call(
          "terminal:jobs",
          { projectId: project },
          true,
        );
        if (!cancelled && result) setJobs(result);
      } finally {
        pending = false;
      }
    };
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [project]);
  const run = async (action, args) => {
    setBusy(true);
    try {
      if (await update(action, args)) {
        const next = await call("terminal:jobs", { projectId: project }, true);
        if (next) setJobs(next);
      }
    } finally {
      setBusy(false);
    }
  };
  if (!jobs || (!jobs.services.length && !jobs.workflows.length))
    return embedded ? <p className="tw-side-empty">{jobs ? msg("m_2ca32beffdc98af8") : msg("m_062a60eb835573b3")}</p> : null;
  return (
    <details className="terminal-jobs" open={embedded || undefined}>
      <summary>
        {msg("m_70ffffee13ca43a4")}
        {jobs.services.length}
        {msg("m_cc8556fd4517487d")}
        {jobs.workflows.length}
        {msg("m_002fadf9eccf8799")}
      </summary>
      {jobs.services.map((s) => (
        <div className="domain-row" key={s.id}>
          <div>
            <strong>{s.command}</strong>
            <small>
              {s.status} {s.port ? msg("m_30a89026a80325a0") + s.port : ""}
            </small>
            <details>
              <summary>{msg("m_28fcae02e0145f0a")}</summary>
              <pre>{s.output || msg("m_18b82c1fe140ffe8")}</pre>
            </details>
          </div>
          <button
            disabled={busy || s.status === "stopping"}
            onClick={() =>
              run("service:stop", { projectId: project, id: s.id })
            }
          >
            {msg("m_4cc44b6b70c2e152")}
          </button>
        </div>
      ))}
      {jobs.workflows.map((w) => (
        <div className="domain-row" key={w.id}>
          <div>
            <strong>{w.name}</strong>
            <small>
              {w.status}
              {msg("m_d60b2ce1a2e24f76")}
              {Math.min(w.cursor + 1, w.steps.length)} / {w.steps.length}
            </small>
            {w.currentReview && <p>{msg("m_7b81ec8cd5aa996f")}</p>}
          </div>
          {w.currentReview && (
            <button
              disabled={busy}
              onClick={() =>
                run("workflow:next", {
                  id: w.id,
                  approvalToken:
                    w.status === "waiting" ? w.reviewToken : undefined,
                })
              }
            >
              {w.status === "waiting"
                ? msg("m_339dd92d02ddfc54")
                : msg("m_e02b156cb8b13a8b")}
            </button>
          )}
        </div>
      ))}
    </details>
  );
}
