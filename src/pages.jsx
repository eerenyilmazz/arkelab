import { msg, locale } from './i18n.mjs';
import React, { useState, useEffect } from "react";
import requirements from "../electron/requirements-status.json";
import { TemplateUpdates } from "./template-updates.jsx";
import { ReleaseManager } from "./development-releases.jsx";
import { UsageReport } from "./usage-report.jsx";
import { CatalogProposal } from "./catalog-proposal.jsx";
import { ScopeSearch } from "./scope-search.jsx";
import { MigrationOperations } from "./migrations.jsx";
export function ScopePage() {
  return (
    <section className="domain-page">
      <h2>{msg("m_800090fec3a24f9e")}</h2>
      <p>{msg("m_51d5f335f03ac65b")}</p>
      {requirements.map((r) => (
        <div className="domain-row" key={r.section}>
          <div>
            <strong>
              {r.section}. {r.name}
            </strong>
            <small>{r.detail}</small>
          </div>
          <span className="tag">
            {r.status === "done"
              ? msg("m_1153922398106012")
              : r.status === "blocked"
                ? msg("m_103edd34cc6700c5")
                : msg("m_11fc1da247205c6e")}
          </span>
        </div>
      ))}
    </section>
  );
}
export function PackageOperations({ state, project, call, update }) {
  const [type, setType] = useState("editorconfig"),
    [plan, setPlan] = useState(null);
  useEffect(() => setPlan(null), [project, type]);
  return (
    <section className="domain-page">
      <h2>{msg("m_a935993bd107d8de")}</h2>
      <p>{msg("m_21bcad34d5bdd1ee")}</p>
      <div className="inline-form">
        <select
          aria-label={msg("m_bb33ac9ac6983bdf")}
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="editorconfig">{msg("m_18295aebef2faa0e")}</option>
          <option value="html-lang-en">{msg("m_3cf0ba8b1c28867d")}</option>
        </select>
        <button
          disabled={!project}
          onClick={async () =>
            setPlan(await call("feature:plan", { projectId: project, type }))
          }
        >{msg("m_b7f22b116cf6beaf")}</button>
      </div>
      {plan && (
        <article className="proposal">
          <h3>{plan.path}</h3>
          <p>
            {plan.idempotent
              ? msg("m_9163a1b8d684fb4f")
              : msg("m_8dc7194f09d9d978")}{" "}{msg("m_96e96fbc9027d26a")}</p>
          <div className="compare">
            <pre>{plan.before || msg("m_ba848ef2488d8578")}</pre>
            <pre>{plan.after}</pre>
          </div>
          <button
            onClick={async () => {
              if (
                await update("feature:apply", { id: plan.id, hash: plan.hash })
              )
                setPlan(null);
            }}
          >{msg("m_a11091025378b8f8")}</button>
        </article>
      )}
      <h2>{msg("m_256d1510cbf42ccc")}</h2>
      <p>{msg("m_9545219606af0421")}</p>
      <button
        disabled={!project}
        onClick={() => update("control:run", { projectId: project })}
      >{msg("m_ba98fd7ed3a6895f")}</button>
      {state.runs
        ?.filter((r) => r.type === "control" && r.projectId === project)
        .slice(-1)
        .map((r) => (
          <article className="proposal" key={r.id}>
            <strong>{r.status}</strong>
            <pre>{r.output}</pre>
          </article>
        ))}
      <TemplateUpdates
        state={state}
        project={project}
        call={call}
        update={update}
      />
      <MigrationOperations key={project} project={project} call={call} update={update} />
    </section>
  );
}
import {
  Plus,
  ArrowUpRight,
  RefreshCw,
  FileText,
  GitBranch,
  Check,
  Play,
  Download,
  Upload,
  ShieldCheck,
} from "lucide-react";

export function ProfilesPage({ state, update, onSwitch, call }) {
  const [name, setName] = useState(""),
    [rename, setRename] = useState(state.profile?.name || "");
  useEffect(() => setRename(state.profile?.name || ""), [state.profile?.id]);
  return (
    <section className="domain-page">
      <h2>{msg("m_0f8e4ae36c4875f0")}</h2>
      <p>{msg("m_920f66d038658e6a")}</p>
      <div className="domain-list">
        {state.profiles?.map((p) => (
          <div className="domain-row" key={p.id}>
            <div>
              <strong>{p.name}</strong>
              <small>
                {p.id === state.profile.id
                  ? msg("m_4e6638d2c35f79b6")
                  : msg("m_e4915fda3c1c2094")}
              </small>
            </div>
            <button
              disabled={p.id === state.profile.id}
              onClick={() => onSwitch(p.id)}
            >
              {p.id === state.profile.id ? msg("m_de913131041341f1") : msg("m_18ce101aeb95e9a5")}
            </button>
          </div>
        ))}
      </div>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await update("profile:create", { name })) setName("");
        }}
      >
        <input
          aria-label={msg("m_0e6910b2cdc1a3d4")}
          placeholder={msg("m_444b9fa0efc32845")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={80}
        />
        <button className="primary">
          <Plus size={15} />{msg("m_80596ec1ddfde5d1")}</button>
      </form>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          update("profile:rename", { id: state.profile.id, name: rename });
        }}
      >
        <input
          aria-label={msg("m_9d875999489cd27d")}
          value={rename}
          onChange={(e) => setRename(e.target.value)}
          required
        />
        <button>{msg("m_3fb8998e50b02b77")}</button>
      </form>
      <h2>{msg("m_4d6c9f0e9ed4e771")}</h2>
      <p>{msg("m_2e949bad82d54f21")}</p>
      <div className="actions">
        <button onClick={() => call("profile:backup")}>{msg("m_867a223cd177cf9b")}</button>
        <button onClick={() => update("profile:restore")}>{msg("m_862c254b748ece32")}</button>
      </div>
      <h2>{msg("m_aaed142d06be1d6b")}</h2>
      <label className="check-row">
        <input
          type="checkbox"
          checked={!!state.preferences?.agentTools}
          onChange={(e) =>
            update("preferences", { agentTools: e.target.checked })
          }
        />{msg("m_492c31f8d621e691")}</label>
      <p>{msg("m_fd7ef9c3c4981652")}</p>
      <h3>{msg("m_f0ded3337e62f39a")}</h3>
      <p>{msg("m_b0f8e9fd5c0e0647")}</p>
      {[
        ["git-read", "Read Git status and diffs"],
        ["recipes", "Run planned npm recipes and read their results"],
        ["packages", "Plan file packages and apply them with a hash check"],
      ].map(([permission, label]) => (
        <label key={permission} className="checkbox-row">
          <input
            type="checkbox"
            checked={
              state.preferences?.agentToolPermissions?.includes(permission) ||
              false
            }
            onChange={(e) =>
              update("preferences", {
                agentToolPermissions: e.target.checked
                  ? [
                      ...(state.preferences.agentToolPermissions || []),
                      permission,
                    ]
                  : (state.preferences.agentToolPermissions || []).filter(
                      (p) => p !== permission,
                    ),
              })
            }
          />
          {label}
        </label>
      ))}
      <code className="command-example">{msg("m_7705d459122037b6")}</code>
      <code className="command-example">{msg("m_09ccb89b08e3e242")}</code>
      <p>{msg("m_0da1b4586115d36a")}</p>
      <h3>{msg("m_9427720881833707")}</h3>
      <label className="check-row">
        <input
          type="checkbox"
          checked={state.preferences?.agentToolPolicy === true}
          onChange={(e) =>
            update("preferences", { agentToolPolicy: e.target.checked })
          }
        />{msg("m_92b4349b5a07d1b1")}</label>
      <p>{msg("m_0e6a2999a289fd79")}</p>
      <label className="check-row">
        <input
          type="checkbox"
          checked={state.preferences?.keepTerminalsOnClose !== false}
          onChange={(e) =>
            update("preferences", { keepTerminalsOnClose: e.target.checked })
          }
        />{msg("m_43ecc7eeec028494")}</label>
      <p>{msg("m_62bab262c48f9595")}</p>
      <label className="field">{msg("m_f34043dd9b3f2491")}<select
          value={state.preferences?.defaultProvider || "shell"}
          onChange={(e) =>
            update("preferences", { defaultProvider: e.target.value })
          }
        >
          <option value="shell">{msg("m_a733285486d54383")}</option>
          <option value="claude">{msg("m_246ef8c1130d56f5")}</option>
          <option value="codex">{msg("m_616efbe96852d8c9")}</option>
        </select>
      </label>
      <p>{msg("m_cde8b5af88672d22")}</p>
    </section>
  );
}
export function WorkflowPage({ state, project, update, call }) {
  const [name, setName] = useState(""),
    [scripts, setScripts] = useState("build,test"),
    [automatic, setAutomatic] = useState(false),
    [waitSeconds, setWaitSeconds] = useState(0),
    [condition, setCondition] = useState(""),
    [agentId, setAgentId] = useState(""),
    [agentPrompt, setAgentPrompt] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <section className="domain-page">
      <h2>{msg("m_20bf44a3a69cb73d")}</h2>
      <p>{msg("m_a7e42e9063fe5970")}</p>
      <form
        className="stack-form"
        onSubmit={async (e) => {
          e.preventDefault();
          await update("workflow:create", {
            name,
            projectId: project,
            options: { automatic, allowModel: !!agentId },
            steps: [
              ...(agentId
                ? [{ type: "agent", sessionId: agentId, prompt: agentPrompt }]
                : []),
              ...scripts
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
                .map((script) => ({ type: "recipe", script })),
              ...(waitSeconds > 0
                ? [{ type: "wait", seconds: waitSeconds }]
                : []),
              ...(condition ? [{ type: "condition", condition }] : []),
              { type: "review" },
            ],
          });
        }}
      >
        <label>{msg("m_6f9dab7bf154200f")}<input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <label>{msg("m_b4db680db7e46ede")}<input
            type="number"
            min="0"
            max="86400"
            value={waitSeconds}
            onChange={(e) => setWaitSeconds(Number(e.target.value))}
          />
        </label>
        <label>{msg("m_6bf936ffe8c60185")}<select
            value={condition}
            onChange={(e) => setCondition(e.target.value)}
          >
            <option value="">{msg("m_4369b336d7d9bbca")}</option>
            <option value="last-run-passed">{msg("m_022f1b4004fdb327")}</option>
            <option value="git-clean">{msg("m_faacbeb44edd10cd")}</option>
          </select>
        </label>
        <label>{msg("m_c16cd7e55d4d82d3")}<select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">{msg("m_0414f66a4dd38b8a")}</option>
            {state.agentSessions
              ?.filter(
                (a) => a.projectId === project && a.status !== "disconnected",
              )
              .map((a) => (
                <option key={a.id} value={a.id}>{msg("m_0592fbebc654b9b9")}{a.id.slice(0, 8)} · {a.status}
                </option>
              ))}
          </select>
        </label>
        {agentId && (
          <label>{msg("m_533180c36197aeac")}<textarea
              required
              value={agentPrompt}
              onChange={(e) => setAgentPrompt(e.target.value)}
              maxLength={16000}
            />
          </label>
        )}
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={automatic}
            onChange={(e) => setAutomatic(e.target.checked)}
          />{" "}{msg("m_d41c849da8f7e92d")}</label>
        <label>{msg("m_07234bbe0c70a8a1")}<input
            value={scripts}
            onChange={(e) => setScripts(e.target.value)}
            placeholder={msg("m_8ded49fa0db5770f")}
          />
        </label>
        <button disabled={!project}>{msg("m_3fa5778850ce11b8")}</button>
      </form>
      {state.workflows
        ?.filter((w) => w.projectId === project)
        .map((w) => (
          <article className="proposal" key={w.id}>
            <h3>{w.name}</h3>
            <p>
              {w.status}{msg("m_26e14c4006e4b9de")}{Math.min(w.cursor + 1, w.steps.length)} /{" "}
              {w.steps.length}{msg("m_b9c240dc0002ac9c")}{w.automatic ? msg("m_f5c3d31594e289e0") : msg("m_358e18ead1a3a038")}
            </p>
            <ol>
              {w.steps.map((s, i) => (
                <li key={i}>
                  {s.type === "recipe"
                    ? msg("m_358fa09662f71ba7") + s.script
                    : s.type === "wait"
                      ? msg("m_22d7bc0c1f539a17", { value0: (s.seconds) })
                      : s.type === "condition"
                        ? msg("m_5970b61182fee4b7", { value0: (s.condition) })
                        : s.type === "agent"
                          ? msg("m_c67844d15c29dd8a", { value0: (s.prompt) })
                          : msg("m_a8042a0435abb9b4")}
                </li>
              ))}
            </ol>
            <div className="actions">
              <button
                disabled={
                  busy ||
                  ["running", "completed", "failed", "cancelled"].includes(
                    w.status,
                  )
                }
                onClick={async () => {
                  setBusy(true);
                  try {
                    await update("workflow:next", {
                      id: w.id,
                      approvalToken:
                        w.status === "waiting" ? w.reviewToken : undefined,
                    });
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {w.status === "waiting"
                  ? msg("m_9ad319795f2640eb")
                  : msg("m_32e88d71fb32739d")}
              </button>
              <button
                disabled={w.status === "completed" || w.status === "cancelled"}
                onClick={() => update("workflow:cancel", { id: w.id })}
              >{msg("m_3f6920a9ead3a4df")}</button>
            </div>
            <details>
              <summary>{msg("m_ad3c208430e27de8")}</summary>
              <pre>{JSON.stringify(w.events, null, 2)}</pre>
            </details>
          </article>
        ))}
    </section>
  );
}
export function KnowledgePage({ state, project, update, call }) {
  const [name, setName] = useState(""),
    [version, setVersion] = useState("1.0.0"),
    [content, setContent] = useState(""),
    [selected, setSelected] = useState(null),
    [branch, setBranch] = useState("main"),
    [exportPlan, setExportPlan] = useState(null);
  return (
    <section className="domain-page">
      <details className="workflow-details"><summary>{msg("m_5bee9585da1cdee7")}</summary>
      <h2>{msg("m_61f9016eb7e61839")}</h2>
      <details>
        <summary>{msg("m_832f3a5711e7cc89")}</summary>
        <ScopeSearch
          key={state.profile?.id + project}
          {...{ state, project, call }}
        />
      </details>
      <p>{msg("m_a6b76d1eb133ab15")}</p>
      <div className="actions">
        <button onClick={() => call("catalog:export")}>
          <Download size={15} />{msg("m_fd4113e5f7975e9d")}</button>
        <button onClick={() => update("catalog:import")}>
          <Upload size={15} />{msg("m_cd844d87263e5266")}</button>
      </div>
      <p>{msg("m_4e58d5f88bfca585")}</p>
      <h2>{msg("m_71095ee9bda25f28")}</h2>
      <details>
        <summary>{msg("m_1c66e0d8935b05cf")}</summary>
        <p>{msg("m_cde2cd8876a88d32")}</p>
        {state.filePackages?.map((p) => {
          const key = p.id + "@" + p.version;
          return (
            <label className="checkbox-row" key={key}>
              <input
                type="checkbox"
                checked={
                  state.preferences?.sharedFilePackages?.includes(key) || false
                }
                onChange={(e) =>
                  update("preferences", {
                    sharedFilePackages: e.target.checked
                      ? [...(state.preferences.sharedFilePackages || []), key]
                      : (state.preferences.sharedFilePackages || []).filter(
                          (v) => v !== key,
                        ),
                  })
                }
              />
              {p.name} · {p.version}
            </label>
          );
        })}
      </details>
      <div className="inline-form">
        <input
          aria-label={msg("m_bfccbb76a768d5f3")}
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          placeholder={msg("m_0d6e4079e36703eb")}
        />
        <button onClick={() => update("team:connect", { branch })}>{msg("m_e828230427dc29a7")}</button>
      </div>
      {state.team && (
        <>
          <p>
            <code>{state.team.path}</code>
            <br />{msg("m_b3d63d22d1d6f970")}{state.team.branch}{msg("m_7b1057b4662c302e")}{" "}
            {state.team.lastFetched || msg("m_1f77b946be717e7b")}
            <br />{msg("m_e22cf90ffb1663f7")}{state.team.remoteCommit || msg("m_0649c21d52fbe1ee")}
          </p>
          <div className="actions">
            <button onClick={() => update("team:download")}>{msg("m_4a6644f2e7164e96")}</button>
            <button
              onClick={async () => setExportPlan(await call("team:plan"))}
            >{msg("m_bee2063ba357a98d")}</button>
          </div>
          {exportPlan && (
            <article className="proposal">
              <h3>{exportPlan.file}</h3>
              {exportPlan.effects.map((e) => (
                <p key={e}>{e}</p>
              ))}
              <div className="compare">
                <pre>{exportPlan.previous || msg("m_ba848ef2488d8578")}</pre>
                <pre>{exportPlan.content}</pre>
              </div>
              <button
                onClick={async () => {
                  if (await update("team:write", { hash: exportPlan.hash }))
                    setExportPlan(null);
                }}
              >{msg("m_b91dadf661f204c5")}</button>
            </article>
          )}
        </>
      )}
      <h2>{msg("m_4c3d948e80da1048")}</h2>
      {!state.incoming?.some((p) => p.status === "pending") && (
        <div className="empty-state">{msg("m_df522859815b70d8")}</div>
      )}
      {state.incoming
        ?.filter((p) => p.status === "pending")
        .map((p) => (
          <CatalogProposal
            key={p.id}
            proposal={p}
            call={call}
            update={update}
          />
        ))}
      <h2>{msg("m_64a58c748835d1b7")}</h2>
      {state.packages?.map((pkg) => (
        <div className="domain-row" key={pkg.id}>
          <div>
            <strong>
              {pkg.name} <span className="tag">{pkg.version}</span>
            </strong>
            <small>
              {pkg.source} · {pkg.kind}
            </small>
          </div>
          <button onClick={() => setSelected(pkg)}>{msg("m_b1153a4010225afd")}</button>
          <button
            disabled={!project}
            onClick={() =>
              update("package:pin", { projectId: project, packageId: pkg.id })
            }
          >{msg("m_4bd62abe18f9c05a")}</button>
        </div>
      ))}
      {selected && (
        <article className="proposal">
          <h3>{selected.name}</h3>
          <pre>{selected.content}</pre>
          <button onClick={() => setSelected(null)}>{msg("m_7b31a9fc4816824b")}</button>
        </article>
      )}
      <h2>{msg("m_9f5d57eaa75c5e05")}</h2>
      <form
        className="stack-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await update("package:save", {
              name,
              version,
              content,
              source: "Personal package",
            })
          ) {
            setName("");
            setContent("");
          }
        }}
      >
        <label>{msg("m_4e71a7ac80c6e669")}<input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
          />
        </label>
        <label>{msg("m_a0119b888c422134")}<input
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            required
            maxLength={40}
          />
        </label>
        <label>{msg("m_a9c69e2f4d437d25")}<textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required
            maxLength={60000}
            rows={8}
          />
        </label>
        <p>{msg("m_d690ce1f4de0a74d")}</p>
        <button className="primary">{msg("m_3b0ee9f3820a0ba6")}</button>
      </form>
      </details>
    </section>
  );
}
export function ToolsPage({ state, project, call, refresh }) {
  const [scan, setScan] = useState(null),
    [file, setFile] = useState(null),
    [query, setQuery] = useState(""),
    [results, setResults] = useState(null),
    [running, setRunning] = useState(false),
    [taskId, setTaskId] = useState(""),
    [context, setContext] = useState(null),
    [newPath, setNewPath] = useState("");
  useEffect(() => {
    setScan(null);
    setFile(null);
    setResults(null);
    setContext(null);
  }, [project, state.profile?.id]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => refresh(), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const open = async (path) => {
    const result = await call("file:read", { projectId: project, path });
    if (result) setFile(result);
  };
  return (
    <section className="domain-page">
      <h2>{msg("m_00c9249fefa41f73")}</h2>
      <p>{msg("m_215f085ffedf962d")}</p>
      <button
        disabled={!project}
        onClick={async () =>
          setScan(await call("project:scan", { projectId: project }))
        }
      >
        <RefreshCw size={15} />{msg("m_364761b0831dd6ae")}</button>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          setFile({ path: newPath, content: "", hash: null });
        }}
      >
        <input
          aria-label={msg("m_f8eef4d3dc39f95f")}
          placeholder={msg("m_5ab4c15b1ca66c1e")}
          value={newPath}
          onChange={(e) => setNewPath(e.target.value)}
          required
        />
        <button disabled={!project}>{msg("m_c4162a312cefad8f")}</button>
      </form>
      {scan && (
        <>
          <p>
            {scan.files.length}{msg("m_9b6a10f2a4ca633d")}{" "}
            {scan.truncated ? msg("m_5b5bd9a2cb0c030e") : msg("m_7c554babd4620a53")}{" "}
            · {new Date(scan.scannedAt).toLocaleString(locale)}
          </p>
          <div className="tools-grid">
            <div className="file-list">
              {scan.files.map((f) => (
                <button key={f} onClick={() => open(f)}>
                  <FileText size={13} />
                  {f}
                </button>
              ))}
            </div>
            <div>
              {file ? (
                <div className="editor">
                  <h3>{file.path}</h3>
                  <textarea
                    aria-label={msg("m_0e01d730957c9f0f")}
                    rows={16}
                    value={file.content}
                    onChange={(e) =>
                      setFile({ ...file, content: e.target.value })
                    }
                  />
                  <button
                    onClick={async () => {
                      const saved = await call("file:write", {
                        projectId: project,
                        ...file,
                      });
                      if (saved) setFile(saved);
                    }}
                  >{msg("m_113e036f5ed3438c")}</button>
                  <button disabled={!file.hash} title={msg("m_7b438e4265992f42")} onClick={()=>call('editor:open',{projectId:project,path:file.path,line:1})}>{msg("m_66faa6ad3f77f99d")}</button>
                  {file.path.endsWith(".html") && (
                    <button
                      onClick={() =>
                        call("preview:open", {
                          projectId: project,
                          path: file.path,
                        })
                      }
                    >{msg("m_b6822a2d48c1f27a")}</button>
                  )}
                  <small>{msg("m_c6fbafae1176c368")}</small>
                </div>
              ) : (
                <div className="empty-state">{msg("m_520ee066227196d1")}</div>
              )}
            </div>
          </div>
          <h2>{msg("m_93b2b70839bf5cd7")}</h2>
          <p>{msg("m_f55d0c6aba9b52e6")}</p>
          <label className="field">{msg("m_14c224a2d56d9bab")}<select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">{msg("m_4b9d23673d9d1801")}</option>
              {state.tasks
                .filter(
                  (t) =>
                    t.projectId === project ||
                    t.projectId ===
                      state.projects.find((p) => p.id === project)
                        ?.parentProjectId,
                )
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </select>
          </label>
          {Object.entries(scan.scripts).map(([name, command]) => (
            <div className="domain-row" key={name}>
              <div>
                <strong>{name}</strong>
                <code>{command}</code>
              </div>
              <button
                disabled={running}
                onClick={async () => {
                  setRunning(true);
                  try {
                    await call("recipe:run", {
                      projectId: project,
                      script: name,
                      taskId: taskId || null,
                    });
                    await refresh();
                  } finally {
                    setRunning(false);
                  }
                }}
              >
                <Play size={14} />
                {running ? msg("m_af7da0bb4dfc668d") : msg("m_79ef801ff99f8018")}
              </button>
            </div>
          ))}
          {!Object.keys(scan.scripts).length && (
            <p>{msg("m_a40e721303f775cb")}</p>
          )}
        </>
      )}
      <h2>{msg("m_b988dfe40bc4178c")}</h2>
      <button
        disabled={!project}
        onClick={async () => {
          const r = await call("context:reindex", { projectId: project });
          if (r)
            setResults({
              results: [],
              source: `Index re-verified with hashes: ${r.indexedCount} files, ${r.changedCount} changes`,
              truncated: r.truncated,
            });
        }}
      >{msg("m_37992684bc778cd0")}</button>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setResults(
            await call("context:search", { projectId: project, query }),
          );
        }}
      >
        <input
          aria-label={msg("m_07ab3cede182acd4")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={msg("m_9c24be2cafb33797")}
          minLength={2}
        />
        <button disabled={!project}>{msg("m_17233932ffda3493")}</button>
      </form>
      {results && (
        <>
          <p>
            {results.results.length}{msg("m_40296f643a547a39")}{results.source}
            {results.truncated ? msg("m_2f9a286a3f565cd3") : ""}
          </p>
          {results.results.map((r, i) => (
            <button
              className="search-result"
              key={i}
              onClick={() => open(r.file)}
            >
              <strong>
                {r.file}:{r.line}
              </strong>
              <span>{r.text}</span>
            </button>
          ))}
        </>
      )}
      <h2>{msg("m_6a6e41f01f9353f7")}</h2>
      {state.runs
        ?.filter((r) => r.projectId === project)
        .slice()
        .reverse()
        .map((r) => (
          <details className="run-record" key={r.id}>
            <summary>
              {r.name} · {r.status} · {r.model ? msg("m_09bd978df414f18c") : msg("m_c722e9996e88dfa8")}{" "}
              · {new Date(r.startedAt).toLocaleString(locale)}
            </summary>
            <pre>{r.output}</pre>
            {r.status === "running" && (
              <button
                onClick={async () => {
                  await call("recipe:cancel", { id: r.id });
                  refresh();
                }}
              >{msg("m_bf36ba6a6fc6e547")}</button>
            )}
          </details>
        ))}
      <h2>{msg("m_d5d4df1ae872c6e2")}</h2>
      <button
        disabled={!project}
        onClick={async () =>
          setContext(await call("context:prepare", { projectId: project }))
        }
      >{msg("m_4d3c1961703abf2d")}</button>
      {context && (
        <article className="proposal">
          <p>
            {context.providerContext} · {context.characters}{msg("m_19f1b4903c188650")}</p>
          {context.prepared.map((p, i) => (
            <p key={i}>
              {p.name}
              {p.version ? " / " + p.version : ""} · {p.characters}{msg("m_44902069647e1891")}{" "}
              {p.reason}
              {p.truncated ? msg("m_e3856abbe4d0ac22") : ""}
            </p>
          ))}
          <pre>{context.text}</pre>
          <button onClick={() => navigator.clipboard.writeText(context.text)}>{msg("m_92cdff8ae4379354")}</button>
        </article>
      )}
      <DecisionPanel
        state={state}
        project={project}
        call={call}
        refresh={refresh}
      />
    </section>
  );
}
function DecisionPanel({ state, project, call, refresh }) {
  const [title, setTitle] = useState(""),
    [content, setContent] = useState(""),
    [sourcePath, setSource] = useState(""),
    [verified, setVerified] = useState(false);
  return (
    <section className="domain-page">
      <h2>{msg("m_6c0553b6f97dcc64")}</h2>
      <p>{msg("m_a55b30af664b88b6")}</p>
      {state.decisions
        ?.filter((d) => d.projectId === project)
        .map((d) => (
          <div className="domain-row" key={d.id}>
            <div>
              <strong>{d.title}</strong>
              <small>
                {d.verification === "user-verified"
                  ? msg("m_3dcdd14cc4d7b8e9")
                  : msg("m_d67f1097e74b5514")}{" "}
                · {d.file}
              </small>
            </div>
          </div>
        ))}
      <details>
        <summary>{msg("m_fbb1b1913a1e2551")}</summary>
        <form
          className="stack-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await call("decision:save", {
                projectId: project,
                values: {
                  title,
                  content,
                  sourcePath: sourcePath || null,
                  verified,
                },
              })
            ) {
              setTitle("");
              setContent("");
              refresh();
            }
          }}
        >
          <label>{msg("m_54ff84a6e5b05a7d")}<input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={150}
            />
          </label>
          <label>{msg("m_4e9c37dbe1810626")}<textarea
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              maxLength={20000}
            />
          </label>
          <label>{msg("m_d11a7366a68dbe25")}<input
              value={sourcePath}
              onChange={(e) => setSource(e.target.value)}
              placeholder={msg("m_b335630551682c19")}
            />
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />{msg("m_4748c463a96053d9")}</label>
          <button disabled={!project}>{msg("m_886550457a68230d")}</button>
        </form>
      </details>
    </section>
  );
}
export function TaskDetails({ task, state, update, start, call, project }) {
  const [description, setDescription] = useState(task.description || ""),
    [acceptance, setAcceptance] = useState(task.acceptance || ""),
    [nextStep, setNextStep] = useState(task.nextStep || ""),
    [handoff, setHandoff] = useState(null);
  return (
    <details className="task-detail">
      <summary>{msg("m_fa544f71b43c5117")}</summary>
      <form
        className="stack-form"
        onSubmit={(e) => {
          e.preventDefault();
          update("task:update", {
            id: task.id,
            changes: { description, acceptance, nextStep },
          });
        }}
      >
        <label>{msg("m_3515d148a82288a6")}<textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label>{msg("m_205f8f61255136d8")}<textarea
            rows={3}
            value={acceptance}
            onChange={(e) => setAcceptance(e.target.value)}
          />
        </label>
        <label>{msg("m_590df44a3a898612")}<input
            value={nextStep}
            onChange={(e) => setNextStep(e.target.value)}
          />
        </label>
        <button>{msg("m_ddcdb8d3610e5672")}</button>
      </form>
      {[
        ["agentFinished", "Agent work finished"],
        ["testsPassed", "Tests verified"],
        ["humanReviewed", "Human reviewed"],
        ["merged", "Merged"],
      ].map(([key, label]) => (
        <label className="check-row" key={key}>
          <input
            type="checkbox"
            checked={!!task[key]}
            onChange={(e) =>
              update("task:update", {
                id: task.id,
                changes: { [key]: e.target.checked },
              })
            }
          />
          {label}
        </label>
      ))}
      <p>{msg("m_871ccbce5060439e")}</p>
      <button
        onClick={async () =>
          setHandoff(
            await call("handoff", {
              projectId: project,
              taskId: task.id,
            }),
          )
        }
      >{msg("m_c23a7ef2500e2322")}</button>
      {handoff && <p>{msg("m_ca3dd1b4d20055d2")}{handoff.path}</p>}
      <div className="actions">
        <button onClick={() => start("claude", task.id)}>{msg("m_3b2715d0db67998d")}</button>
        <button onClick={() => start("codex", task.id)}>{msg("m_69a1ac9a0d67893d")}</button>
      </div>
      {state.sessions
        .filter((s) => s.taskId === task.id)
        .map((s) => (
          <p key={s.id}>
            {s.provider} · {s.status}
          </p>
        ))}
      {state.runs
        ?.filter((r) => r.taskId === task.id)
        .map((r) => (
          <p key={r.id}>
            {r.name} · {r.status}
          </p>
        ))}
    </details>
  );
}
export function GitFiles({ project, call }) {
  const [files, setFiles] = useState(null);
  const refresh = async () =>
    setFiles(await call("git:files", { projectId: project }));
  useEffect(() => setFiles(null), [project]);
  return (
    <section className="git-file-panel">
      <button disabled={!project} onClick={refresh}>
        <RefreshCw size={14} />{msg("m_24821630347bf197")}</button>
      {files?.map((f) => (
        <div className="domain-row" key={f.path}>
          <div>
            <strong>{f.path}</strong>
            <small>
              {f.status}
              {f.conflict ? msg("m_d00324f1787954cf") : ""}
            </small>
          </div>
          <button
            onClick={async () => {
              if (
                (await call("git", {
                  projectId: project,
                  action: f.staged ? "unstage" : "stage",
                  value: f.path,
                })) !== null
              )
                refresh();
            }}
          >
            {f.staged ? msg("m_590b268d692021b1") : msg("m_63a586684edeffb8")}
          </button>
        </div>
      ))}
      {files?.length === 0 && <p>{msg("m_5bbf7037fe1e41ad")}</p>}
    </section>
  );
}
export function DevelopmentPage({ state, project, update, call }) {
  const [branch, setBranch] = useState("");
  return (
    <section className="domain-page">
      <h2>{msg("m_9176bacd79e3be34")}</h2>
      <p>{msg("m_a3c7339fccda2e89")}</p>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await update("dev:worktree", { projectId: project, branch }))
            setBranch("");
        }}
      >
        <input
          aria-label={msg("m_87c83f3e2d72daed")}
          placeholder={msg("m_aea819428ce881ff")}
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          pattern="[a-zA-Z0-9][a-zA-Z0-9_-]{0,60}"
          required
        />
        <button disabled={!project}>
          <GitBranch size={15} />{msg("m_bf82303eed30fc02")}</button>
      </form>
      {state.projects
        .filter((p) => p.parentProjectId)
        .map((p) => (
          <div className="domain-row" key={p.id}>
            <div>
              <strong>{p.name}</strong>
              <small>{p.branch}</small>
              <code>{p.path}</code>
            </div>
          </div>
        ))}
      <ReleaseManager call={call} />
    </section>
  );
}
export function UsagePage({ state, project, call }) {
  return <UsageReport state={state} project={project} call={call}/>;
}
