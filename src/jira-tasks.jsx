import { msg } from './i18n.mjs';
import React, { useState } from "react";
export function JiraTasks({ connection: c, state, project, call, update }) {
  const [task, setTask] = useState(""),
    [key, setKey] = useState(""),
    [types, setTypes] = useState([]),
    [type, setType] = useState(""),
    [plan, setPlan] = useState(null),
    [link, setLink] = useState(null),
    [busy, setBusy] = useState(false),
    [board, setBoard] = useState(c.boardId || ""),
    [filter, setFilter] = useState(c.filterId || ""),
    [mapping, setMapping] = useState(
      c.statusMapping || {
        new: "todo",
        indeterminate: "in_progress",
        done: "done",
      },
    );
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const tasks = state.tasks.filter(
    (t) => t.projectId === project && t.source !== "jira",
  );
  return (
    <section className="jira-task-tools">
      <h3>{msg("m_d9ea6017d84b60fa")}</h3>
      <p>{msg("m_4e0cb41230978e7d")}</p>
      <label className="agent-question">{msg("m_62f05586c2bdd2cb")}<select
          aria-label={msg("m_69f70372e7d65497")}
          value={task}
          onChange={(e) => {
            setTask(e.target.value);
            setPlan(null);
            setLink(null);
          }}
        >
          <option value="">{msg("m_ae00bb8257d7a960")}</option>
          {tasks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </label>
      <div className="service-form">
        <label>{msg("m_1b0ce385aafe5c30")}<input
            aria-label={msg("m_af4871561bf2574f")}
            placeholder={c.projectKey + "-123"}
            value={key}
            onChange={(e) => {
              setKey(e.target.value.toUpperCase());
              setLink(null);
            }}
          />
        </label>
        <button
          disabled={busy || !task || !key || !c.ui}
          onClick={() =>
            run(async () => {
              setLink(
                await call("jira:link-plan", { id: c.id, taskId: task, key }),
              );
              setPlan(null);
            })
          }
        >{msg("m_f62667fdb7c905bb")}</button>
        <button
          type="button"
          disabled={busy || !key || !c.ui}
          onClick={() => run(() => update("jira:import", { id: c.id, key }))}
        >{msg("m_0c1ce885493a1bb4")}</button>
      </div>
      {link && (
        <div className="jira-plan">
          <strong>
            {link.localTitle} → {link.key} · {link.summary}
          </strong>
          <p>
            {link.otherTaskId
              ? msg("m_3de7f7a2c7708df1", { value0: (link.remappedRecords) })
              : msg("m_d0b9e1c763442e41")}
          </p>
          <button
            disabled={busy || !c.ui}
            onClick={() =>
              run(async () => {
                if (
                  await update("jira:link-apply", { id: c.id, planId: link.id })
                )
                  setLink(null);
              })
            }
          >{msg("m_0fd1f65f3162a165")}</button>
        </div>
      )}
      <h3>{msg("m_409e63adf5fa6967")}</h3>
      <button
        disabled={busy || !c.ui}
        onClick={() =>
          run(async () => {
            const result = await call("jira:types", { id: c.id });
            if (result) setTypes(result);
          })
        }
      >{msg("m_7471f623019801e5")}</button>
      <div className="service-form">
        <label>{msg("m_29522afcf0264e1f")}<select
            aria-label={msg("m_aa1ee5eee3989729")}
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPlan(null);
            }}
          >
            <option value="">{msg("m_6e1e4b9a64b3e5d9")}</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={busy || !task || !type || !c.ui}
          onClick={() =>
            run(async () => {
              setPlan(
                await call("jira:create-plan", {
                  id: c.id,
                  taskId: task,
                  issueTypeId: type,
                }),
              );
              setLink(null);
            })
          }
        >{msg("m_e3e41c97901fd817")}</button>
      </div>
      {plan && (
        <div className="jira-plan">
          <h4>{msg("m_fb952639fbcf7f1d")}{plan.fields.summary}</h4>
          <p>{msg("m_134fa363facaa3de")}{c.projectKey}{msg("m_0fc8cc38e376f826")}{plan.marker}{msg("m_6ac42df1ecb01882")}</p>
          <details>
            <summary>{msg("m_3093f7285a76024e")}</summary>
            <pre>{JSON.stringify(plan.fields, null, 2)}</pre>
          </details>
          <button
            disabled={busy || !c.ui}
            onClick={() =>
              run(async () => {
                if (
                  await update("jira:create-enqueue", {
                    id: c.id,
                    planId: plan.id,
                  })
                )
                  setPlan(null);
              })
            }
          >{msg("m_d02d8e97d943dc96")}</button>
        </div>
      )}
      <details>
        <summary>{msg("m_6ae0f485210e83fd")}</summary>
        <form
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            run(() =>
              update("jira:settings", {
                id: c.id,
                boardId: board ? Number(board) : null,
                filterId: filter ? Number(filter) : null,
                statusMapping: mapping,
              }),
            );
          }}
        >
          <label>{msg("m_ab2210d88b6da9f2")}<input
              aria-label={msg("m_6ce2139b062d09b8")}
              type="number"
              min="1"
              value={board}
              onChange={(e) => setBoard(e.target.value)}
            />
          </label>
          <label>{msg("m_45f02ac49f5cae73")}<input
              aria-label={msg("m_2ead3ccac1cee1ec")}
              type="number"
              min="1"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <p>{msg("m_56f0890530d8ed6d")}{c.projectKey}{" "}{msg("m_0c78bdbbaad25a24")}</p>
          {[
            ["new", "Jira new"],
            ["indeterminate", "Jira in progress"],
            ["done", "Jira done"],
          ].map(([category, label]) => (
            <label key={category}>
              {label}
              <select
                aria-label={label + msg("m_5589c895ec3ed3b5")}
                value={mapping[category]}
                onChange={(e) =>
                  setMapping((old) => ({ ...old, [category]: e.target.value }))
                }
              >
                {[
                  ["todo", "Todo"],
                  ["triage", "Triage"],
                  ["ready", "Ready"],
                  ["in_progress", "In Progress"],
                  ["in_review", "In Review"],
                  ["in_test", "In Test"],
                  ["blocked", "Blocked"],
                  ["done", "Done"],
                  ["cancelled", "Cancelled"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button disabled={busy || !c.ui}>{msg("m_c8e272f3ebf0d725")}</button>
        </form>
      </details>
    </section>
  );
}
