import { msg, locale } from './i18n.mjs';
import React, { useEffect, useState } from "react";
import { Play, Square, ShieldCheck } from "lucide-react";
const status = {
  connecting: "Connecting",
  idle: "Ready",
  starting: "Starting turn",
  running: "Running",
  "waiting-approval": "Waiting for reply",
  "limit-waiting": "Waiting for limit",
  interrupting: "Kesiliyor",
  uncertain: "Result uncertain; not resent",
  failed: "Error",
  disconnected: "Not connected",
};
export function ApprovalInbox({ state, open }) {
  const pending = state.approvals?.filter((a) => a.status === "pending") || [];
  if (!pending.length) return null;
  return (
    <section className="approval-inbox">
      <div className="section-header">
        <h2>{msg("m_cc381e36c4f2e6d3")}</h2>
        <ShieldCheck size={18} />
      </div>
      {pending.map((a) => (
        <div className="domain-row" key={a.id}>
          <div>
            <strong>
              {state.projects.find((p) => p.id === a.projectId)?.name ||
                msg("m_7b321d627cb15a81")}{" "}
              ·{" "}
              {a.payload.method.includes("commandExecution")
                ? msg("m_c043fc24113273e9")
                : a.payload.method.includes("fileChange")
                  ? msg("m_c47c37027c1db181")
                  : msg("m_2730ecf60d61b04c")}
            </strong>
            <small>
              {a.payload.params.reason ||
                a.payload.params.command ||
                msg("m_675c5ecd0850a3c4")}
            </small>
            <small>
              {new Date(a.createdAt).toLocaleString(locale)}{msg("m_635daa8bd547e6bb")}</small>
          </div>
          <button onClick={() => open(a.projectId)}>{msg("m_8b74939c7481b46c")}</button>
        </div>
      ))}
    </section>
  );
}
export function AgentsPage({ state, project, call, update }) {
  const [records, setRecords] = useState([]),
    [task, setTask] = useState(""),
    [sandbox, setSandbox] = useState("read-only"),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false,
      pending = false;
    setRecords([]);
    setTask("");
    const refresh = async () => {
      if (!project || pending) return;
      pending = true;
      try {
        const result = await call("agent:list", { projectId: project }, true);
        if (result && !cancelled) setRecords(result);
      } finally {
        pending = false;
      }
    };
    refresh();
    const timer = setInterval(refresh, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [project, state.profile?.id]);
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="domain-page agents-page">
      <h2>{msg("m_3f535f5a0104b8b3")}</h2>
      <p>{msg("m_5bd11b878e6e11cf")}</p>
      <div className="service-form">
        <label>{msg("m_87cbe59e5f4166a8")}<select
            aria-label={msg("m_40fc228c5549cd63")}
            value={task}
            onChange={(e) => setTask(e.target.value)}
          >
            <option value="">{msg("m_b43dfdfd77d090da")}</option>
            {state.tasks
              .filter((t) => t.projectId === project)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
          </select>
        </label>
        <label>{msg("m_8326bb108a4147a9")}<select
            aria-label={msg("m_38251b2b21a86c9e")}
            value={sandbox}
            onChange={(e) => setSandbox(e.target.value)}
          >
            <option value="read-only">{msg("m_c66561b3df3a547a")}</option>
            <option value="workspace-write">{msg("m_ffb237d8bec88b4d")}</option>
          </select>
        </label>
        <button
          disabled={busy || !project}
          onClick={() =>
            run(() =>
              update("agent:connect", {
                projectId: project,
                taskId: task || null,
                sandbox,
              }),
            )
          }
        >{msg("m_61387d58bdc9650a")}</button>
      </div>
      <p>{msg("m_dbfe72acba60419f")}</p>
      {!records.length && <p>{msg("m_50c31120e0cdd115")}</p>}
      {[...records].reverse().map((record) => (
        <AgentRecord
          key={record.id}
          record={record}
          call={call}
          state={state}
          update={update}
          run={run}
          busy={busy}
          sandbox={sandbox}
          project={project}
        />
      ))}
    </section>
  );
}
function AgentRecord({
  record: r,
  call,
  state,
  update,
  run,
  busy,
  sandbox,
  project,
}) {
  const [text, setText] = useState(""),
    [attachments, setAttachments] = useState([]);
  const pending =
    state.approvals?.filter(
      (a) => a.sessionId === r.id && a.status === "pending",
    ) || [];
  const working = [
    "starting",
    "running",
    "waiting-approval",
    "interrupting",
    "uncertain",
  ].includes(r.status);
  const quota = r.quota?.rateLimits;
  return (
    <article className="agent-record">
      <div className="domain-row">
        <div>
          <strong>{msg("m_0592fbebc654b9b9")}{status[r.status] || r.status}</strong>
          <small>
            {r.threadId || msg("m_d7bfa60e738e1a00")} ·{" "}
            {r.sandbox === "read-only"
              ? msg("m_c66561b3df3a547a")
              : msg("m_675d6f65b78c6e48")}
            {r.model ? " · " + r.model : ""}
          </small>
        </div>
        {r.live ? (
          <button
            disabled={busy}
            onClick={() => run(() => update("agent:close", { id: r.id }))}
          >
            <Square size={13} />{" "}
            {[
              "running",
              "starting",
              "waiting-approval",
              "interrupting",
            ].includes(r.status)
              ? msg("m_abbbe7558b50eadc")
              : msg("m_39883cf78b65a123")}
          </button>
        ) : (
          r.threadId && (
            <button
              disabled={busy}
              onClick={() =>
                run(() =>
                  update("agent:connect", {
                    projectId: project,
                    resumeId: r.id,
                    sandbox,
                  }),
                )
              }
            >{msg("m_a2f52587dc3fa084")}</button>
          )
        )}
      </div>
      {r.error && <p role="alert">{r.error}</p>}
      {r.usageWarning && <p role="alert">{r.usageWarning}</p>}
      {r.instructionSources?.length > 0 && (
        <details>
          <summary>{msg("m_fae7098145620fb9")}</summary>
          {r.instructionSources.map((s, i) => (
            <p key={i}>{typeof s === "string" ? s : JSON.stringify(s)}</p>
          ))}
        </details>
      )}
      {pending.map((a) => (
        <Approval
          key={a.id}
          approval={a}
          busy={busy}
          run={run}
          update={update}
        />
      ))}
      {r.live && (
        <>
          <form
            className="agent-input"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                if (
                  await update("agent:send", {
                    id: r.id,
                    text,
                    attachments: attachments.map((a) => a.id),
                  })
                ) {
                  setText("");
                  setAttachments([]);
                }
              });
            }}
          >
            <label>{msg("m_1331ff1098ad6df6")}<textarea
                aria-label={msg("m_446271e758155746")}
                className="merge-editor"
                required
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={working || busy}
                spellCheck={false}
              />
            </label>
            <div className="actions">
              <button
                type="button"
                disabled={busy || working}
                onClick={() =>
                  run(async () => {
                    const selected = await call("agent:attachments", {
                      id: r.id,
                    });
                    if (selected?.length) setAttachments(selected);
                  })
                }
              >{msg("m_39d01baaf5d6f114")}</button>
              <button disabled={busy || working || !text.trim()}>
                <Play size={14} />{msg("m_5ffffbec58374e5b")}</button>
              {working && r.status !== "uncertain" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(() => update("agent:interrupt", { id: r.id }))
                  }
                >{msg("m_aeb2282241e518eb")}</button>
              )}
            </div>
          </form>
          <button
            disabled={busy}
            onClick={() => run(() => update("agent:quota", { id: r.id }))}
          >{msg("m_6178d1d6b8bb82ac")}</button>
        </>
      )}
      {attachments.length > 0 && (
        <section>
          <h4>{msg("m_7a4927d80881b994")}</h4>
          {attachments.map((a) => (
            <p key={a.id}>
              {a.name} · {a.kind} · {(a.bytes / 1024).toFixed(1)}{msg("m_550fde8751fff8ef")}{" "}
              <button
                onClick={() =>
                  setAttachments((old) => old.filter((f) => f.id !== a.id))
                }
              >{msg("m_87b70f06a6df929d")}</button>
            </p>
          ))}
          <p>{msg("m_05d62be4f949428a")}</p>
        </section>
      )}
      <p>{msg("m_c0dc61e2aa97698d")}{" "}
        {r.usage
          ? msg("m_ea7761b8bd8c5b4d", { value0: (r.usage.input.toLocaleString(locale)), value1: (r.usage.output.toLocaleString(locale)) })
          : msg("m_1c5b653893e89d57")}{msg("m_ccbfd7d4ddbeebfe")}</p>
      {quota && (
        <div className="quota-observation">
          <p>{msg("m_ba511e94d4f2f02e")}{new Date(r.quota.observedAt).toLocaleString(locale)}{" "}
            · {quota.limitId || msg("m_c47c939160e27155")}
          </p>
          {[quota.primary, quota.secondary].filter(Boolean).map((q, i) => (
            <p key={i}>{msg("m_815c1246eb92ce95")}{i + 1}: %{q.usedPercent}{msg("m_1aadec9139530d75")}{q.resetsAt
                ? msg("m_0e00838aad9c9458") +
                  new Date(q.resetsAt * 1000).toLocaleString(locale)
                : msg("m_62ff6daaad71c373")}
            </p>
          ))}
        </div>
      )}
      {r.live && (
        <AgentPolicy record={r} update={update} run={run} busy={busy} />
      )}
      <details>
        <summary>{msg("m_2a1e3cf488c7cb2a")}</summary>
        <pre>
          {r.output ||
            r.preview ||
            msg("m_76998276f031f7fb")}
        </pre>
        <p>
          {r.turns.length}{msg("m_947b06d4a756f25f")}</p>
      </details>
    </article>
  );
}
function AgentPolicy({ record: r, update, run, busy }) {
  const [autoResume, setResume] = useState(!!r.policy?.autoResume),
    [prepareHandoff, setHandoff] = useState(!!r.policy?.prepareHandoff),
    [maxAttempts, setAttempts] = useState(r.policy?.maxAttempts || 2),
    [tokenThreshold, setThreshold] = useState(
      r.policy?.tokenThreshold || 50000,
    );
  useEffect(() => {
    setResume(!!r.policy?.autoResume);
    setHandoff(!!r.policy?.prepareHandoff);
    setAttempts(r.policy?.maxAttempts || 2);
    setThreshold(r.policy?.tokenThreshold || 50000);
  }, [r.policy?.updatedAt]);
  return (
    <details className="agent-policy">
      <summary>{msg("m_2681e15632a95ba1")}</summary>
      <p>{msg("m_433b6725880eb348")}</p>
      <form
        className="stack-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(() =>
            update("agent:policy", {
              id: r.id,
              autoResume,
              prepareHandoff,
              maxAttempts,
              tokenThreshold,
            }),
          );
        }}
      >
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={autoResume}
            onChange={(e) => setResume(e.target.checked)}
          />{msg("m_e350152c08a3390d")}</label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            disabled={!r.taskId}
            checked={prepareHandoff}
            onChange={(e) => setHandoff(e.target.checked)}
          />{msg("m_7f5da2a5b4f8c67b")}{!r.taskId ? msg("m_b441d2dfe666d511") : ""}
        </label>
        <label>{msg("m_1b50716f51646982")}<input
            aria-label={msg("m_2d072498f9318ee5")}
            type="number"
            min="1"
            max="3"
            value={maxAttempts}
            onChange={(e) => setAttempts(Number(e.target.value))}
          />
        </label>
        <label>{msg("m_8831bedbe601aad0")}<input
            aria-label={msg("m_125b144524d1158b")}
            type="number"
            min="1000"
            max="10000000"
            value={tokenThreshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
        </label>
        <p>{msg("m_d31bd59aac93bd60")}</p>
        <button disabled={busy}>{msg("m_5c605784c21e339b")}</button>
      </form>
      <p>{r.policy?.usedAttempts || 0}{msg("m_85809da0c9652a83")}</p>
      {r.limitWait && (
        <p>{msg("m_19d86925eaeb07cc")}{r.limitWait.state}
          {r.limitWait.dueAt
            ? msg("m_ddda117aa4b7348c") +
              new Date(r.limitWait.dueAt).toLocaleString(locale)
            : ""}
          {r.limitWait.reason ? " · " + r.limitWait.reason : ""}
        </p>
      )}
      {r.handoffFile && (
        <p>{msg("m_5a207cc481eac9fc")}{r.handoffFile}{msg("m_22c9b79305735dd3")}</p>
      )}
      {r.handoffError && (
        <p role="alert">{msg("m_8d403d865739a150")}{r.handoffError}</p>
      )}
    </details>
  );
}
function Approval({ approval: a, busy, run, update }) {
  const [answers, setAnswers] = useState({}),
    p = a.payload.params,
    input = a.payload.method === "item/tool/requestUserInput";
  return (
    <section className="agent-approval" aria-label={msg("m_7ca3933120bc0c33")}>
      <h3>
        {input ? msg("m_5623c44aa648e4a4") : msg("m_a3c7519b8ee2391f")}
      </h3>
      <p>
        {p.reason || msg("m_3def2ee422379e5e")} ·{" "}
        {new Date(a.createdAt).toLocaleString(locale)}
      </p>
      {p.command && <pre>{p.command}</pre>}
      {p.cwd && <p>{msg("m_8fba4a8a6457c819")}{p.cwd}</p>}
      {a.payload.item && (
        <details open>
          <summary>{msg("m_07bdd19c6561d185")}</summary>
          <pre>{JSON.stringify(a.payload.item, null, 2)}</pre>
        </details>
      )}
      <details>
        <summary>{msg("m_379e962ee8097a4d")}</summary>
        <pre>{JSON.stringify(p, null, 2)}</pre>
      </details>
      {input ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() =>
              update("agent:respond", {
                id: a.sessionId,
                approvalId: a.id,
                hash: a.hash,
                answers,
              }),
            );
          }}
        >
          {(p.questions || []).map((q) => (
            <label className="agent-question" key={q.id}>
              {q.question || q.header}
              <input
                required
                aria-label={q.question || q.header}
                value={answers[q.id] || ""}
                onChange={(e) =>
                  setAnswers((old) => ({ ...old, [q.id]: e.target.value }))
                }
                list={"answers-" + a.id + q.id}
              />
              <datalist id={"answers-" + a.id + q.id}>
                {q.options?.map((o) => (
                  <option key={o.label} value={o.label}>
                    {o.description}
                  </option>
                ))}
              </datalist>
            </label>
          ))}
          <button disabled={busy}>{msg("m_38fd1de3aed60b1c")}</button>
        </form>
      ) : (
        <div className="actions">
          {[
            ["accept", "Allow only this operation"],
            ["decline", "Reject the operation"],
            ["cancel", "Reject and stop the turn"],
          ].map(([decision, label]) => (
            <button
              key={decision}
              disabled={busy}
              onClick={() =>
                run(() =>
                  update("agent:respond", {
                    id: a.sessionId,
                    approvalId: a.id,
                    hash: a.hash,
                    decision,
                  }),
                )
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <small>{msg("m_2d2938ab8cb1769f")}</small>
    </section>
  );
}
