import { msg, locale } from "./i18n.mjs";
import React, { useEffect, useState } from "react";

const recommendations = [
  { model: "qwen2.5-coder:7b", ram: 8, download: 4.7, title: "Fast daily development", detail: "Code explanation, small fixes and test ideas." },
  { model: "qwen2.5-coder:14b", ram: 16, download: 9, title: "Stronger code review", detail: "Refactoring, diff review and longer context." },
  { model: "deepseek-r1:8b", ram: 16, download: 5.2, title: "Error analysis", detail: "Test output and step-by-step debugging." },
  { model: "llama3.2:3b", ram: 8, download: 2, title: "Fast documentation", detail: "Short summaries, README and task plans." },
];
const keepAliveOptions = [["0", "Unload now"], ["5m", "Keep 5 minutes"], ["30m", "Keep 30 minutes"]];
const fileTemplates = {
  explain: (file) => `Explain the ${file} file below in English. Write its purpose, main flow, important functions and risks to watch as bullet points.`,
  tests: (file) => `Explain the ${file} produce test scenarios for the file. Write the happy path, boundary cases and error cases under separate headings; if possible give sample test code that matches the project's test style.`,
};
const bytes = (value) => typeof value === "number" && value >= 0 ? `${(value / 1024 ** 3).toFixed(value > 10 * 1024 ** 3 ? 0 : 1)} GB` : "Size unknown";

export function ModelEndpointsPage({ state, project, update, call, refresh, start }) {
  const [name, setName] = useState("Local Ollama"),
    [address, setAddress] = useState("http://127.0.0.1:11434"),
    [endpoint, setEndpoint] = useState(""),
    [model, setModel] = useState(""),
    [prompt, setPrompt] = useState(""),
    [response, setResponse] = useState(""),
    [busy, setBusy] = useState(false),
    [tools, setTools] = useState(null),
    [resources, setResources] = useState(null),
    [files, setFiles] = useState(null),
    [fileFilter, setFileFilter] = useState(""),
    [filePath, setFilePath] = useState("");
  const selected = state.modelEndpoints?.find((e) => e.id === endpoint);
  const detectTools = async () => setTools(await call("provider:detect"));
  useEffect(() => { detectTools(); call("resource:snapshot", undefined, true).then(setResources); }, []);
  useEffect(() => {
    if (!endpoint && state.modelEndpoints?.length) setEndpoint(state.modelEndpoints[0].id);
  }, [endpoint, state.modelEndpoints?.length]);
  useEffect(() => { setFiles(null); setFilePath(""); }, [project]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(refresh, 1500);
    return () => clearInterval(timer);
  }, [busy]);
  const commandTools = (tools || []).filter((tool) => tool.id !== "shell");
  const defaults = state.projects?.find((item) => item.id === project)?.localModels || {};
  const recentRuns = state.runs?.filter((run) => run.projectId === project && run.output).slice().reverse().slice(0, 5) || [];
  const recentModels = [...new Set((state.modelRuns || []).filter((run) => run.type !== "model-pull" && run.endpointId === endpoint && run.projectId === project).slice().reverse().map((run) => run.model))].filter((name) => selected?.models?.some((item) => item.name === name)).slice(0, 3);
  const installed = (selected?.models || []).slice().sort((a, b) => (selected.favorites?.includes(b.name) ? 1 : 0) - (selected.favorites?.includes(a.name) ? 1 : 0));
  const installedSize = installed.reduce((total, item) => total + (typeof item.size === "number" ? item.size : 0), 0);
  const diskFreeGb = typeof selected?.diskFree === "number" ? selected.diskFree / 1024 ** 3 : null;
  const matchingFiles = (files || []).filter((relative) => relative.toLocaleLowerCase().includes(fileFilter.toLocaleLowerCase())).slice(0, 200);
  const prepareFile = async (kind) => {
    if (!filePath) return;
    const result = await call("file:read", { projectId: project, path: filePath });
    if (!result) return;
    const preferred = defaults[kind === "explain" ? "docs" : "review"];
    if (preferred?.endpointId === selected?.id && selected.models?.some((item) => item.name === preferred.model)) setModel(preferred.model);
    setPrompt(`${fileTemplates[kind](filePath)}\n\n${result.content.slice(0, 14000)}`);
  };
  const memoryGb = resources ? Math.round(resources.totalMemory / 1024 ** 3) : null;
  const pull = async (recommended) => {
    if (!selected || busy) return;
    setBusy(true);
    try { await update("model:pull", { id: selected.id, model: recommended }); await refresh(); }
    finally { setBusy(false); }
  };
  return <section className="domain-page local-tools-page">
    <h2>{msg("m_4265e24b7f7f36d5")}</h2>
    <p>{msg("m_892d290e20937fe1")}</p>
    <h3>{msg("m_45c73703ae5c986b")}</h3>
    <p>{msg("m_028d10e40d3548c7")}</p>
    <p className="local-model-hardware">{memoryGb ? msg("m_fe2cb15251478ef7", { value0: (memoryGb) }) : msg("m_39539195410fc16f")}{msg("m_dfc18cf1cea35e14")}</p>
    <div className="local-tool-grid recommendation-grid">
      {recommendations.map((item) => <article className={memoryGb && memoryGb >= item.ram ? "local-tool-card ready" : "local-tool-card"} key={item.model}>
        <div><strong>{item.title}</strong><small>{item.model}{msg("m_56d54c53e7258ebf")}{item.ram}{msg("m_59b31a74d20edfc5")}{item.download}{msg("m_88a54633dc7e7ed6")}</small></div>
        <p>{item.detail}</p>
        <small>{memoryGb && memoryGb >= item.ram ? msg("m_f0423ae497fb8b51") : msg("m_6074bccdd8e3ad00")}{diskFreeGb !== null && diskFreeGb < item.download + 2 ? msg("m_f205f62aa6689b7a") : ""}</small>
        <button disabled={!selected || busy} onClick={() => pull(item.model)}>{busy ? msg("m_de3958b10b289ea9") : msg("m_5bd58f06d9c3c561")}</button>
      </article>)}
    </div>
    <div className="local-tool-grid endpoint-grid">
      {state.modelEndpoints?.map((item) => <article className={endpoint === item.id ? "local-tool-card selected" : "local-tool-card"} key={item.id}>
        <div><strong>{item.name}</strong><small>{item.error ? msg("m_159dae4d54c21883") : item.models?.length ? msg("m_ba78e040441e069d", { value0: (item.models.length) }) : msg("m_ada5f0684b796f29")}</small></div>
        <p>{item.origin}</p>
        <div className="actions"><button onClick={() => { setEndpoint(item.id); setModel(""); }}>{msg("m_dcc084f9a2e12f9c")}</button><button disabled={busy} onClick={() => update("model:detect", { id: item.id })}>{msg("m_d1a55ee26ef95045")}</button></div>
      </article>)}
      {!state.modelEndpoints?.length && <p className="empty-state">{msg("m_b994c0234adfce4d")}</p>}
    </div>
    {(!state.modelEndpoints?.length || selected?.error) && <section className="ollama-setup">
      <h3>{msg("m_2834a870f84b34b1")}</h3>
      <ol>
        <li>{msg("m_d56b7cd0582d5f49")}</li>
        <li>{msg("m_6d9ef88176c0f7d8")}<code>{msg("m_d3ab50dcd6f626a8")}</code>{msg("m_dd6e0dba1a47762a")}</li>
        <li>{msg("m_69889b7dd5315bf0")}<code>{msg("m_b26993598dffd1f1")}</code>{msg("m_017506ed0e891d26")}</li>
      </ol>
      <div className="actions"><button onClick={() => call("model:install-guide")}>{msg("m_85c1f6e7d3ea2217")}</button>{start && project && <button onClick={() => start("shell")}>{msg("m_ad682d684e323644")}</button>}</div>
    </section>}
    <form className="stack-form local-endpoint-form" onSubmit={(event) => { event.preventDefault(); update("model:save", { name, address }); }}>
      <h3>{msg("m_046bf0f02be84807")}</h3>
      <label>{msg("m_9006ce1450a2b273")}<input required value={name} maxLength={80} onChange={(event) => setName(event.target.value)} /></label>
      <label>{msg("m_89b6ea7daffeafbc")}<input required value={address} onChange={(event) => setAddress(event.target.value)} /></label>
      <button>{msg("m_eaa2d47227797019")}</button>
    </form>
    <details className="cli-tools">
      <summary>{msg("m_2d695c9002098f6b")}</summary>
      <p>{msg("m_25f7f341fe1535d2")}</p>
      <div className="local-tools-heading"><h3>{msg("m_058a50e6466881a5")}</h3><button onClick={detectTools}>{msg("m_5579cf14ad105344")}</button></div>
      <div className="local-tool-grid">
        {commandTools.map((tool) => <article className={tool.installed ? "local-tool-card ready" : "local-tool-card"} key={tool.id}>
          <div><strong>{tool.name}</strong><small>{tool.installed ? msg("m_970dbbd01996fa2e") : msg("m_acb74a2c645c1762")} · {tool.version || msg("m_3b5afeb0ed88546f")}</small></div>
          <p>{tool.id === "opencode" ? msg("m_9385df5e3df36e82") : msg("m_72b75981f4de01c6")}</p>
          <button disabled={!tool.installed || !project || !start} onClick={() => start(tool.id)}>{msg("m_58b1dc2715ed4cb5")}</button>
        </article>)}
        {!tools && <p role="status">{msg("m_b2f122f5d3d37b9f")}</p>}
      </div>
    </details>
    <label className="agent-question">{msg("m_fc7c7ffd73794b06")}<select aria-label={msg("m_fc7c7ffd73794b06")} value={endpoint} onChange={(event) => { setEndpoint(event.target.value); setModel(""); }}><option value="">{msg("m_6f4ce9ef5d168cfe")}</option>{state.modelEndpoints?.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.origin}</option>)}</select></label>
    {selected && <>
      <section className="endpoint-workbench">
        <div className="local-tools-heading"><div><h3>{selected.name}</h3><small>{selected.origin}</small></div><button disabled={busy} onClick={() => update("model:detect", { id: selected.id })}>{msg("m_25efb6b8d3bcdf8c")}</button></div>
        {selected.error && <p role="alert">{msg("m_c95efaeebcad4eac")}{selected.error}{msg("m_0af3717651b6d85f")}</p>}
        <p>{msg("m_8a3d6d326d02ace7")} {selected.checkedAt ? new Date(selected.checkedAt).toLocaleString(locale) : msg("m_8346a74078de4792")} {msg("m_d8d8517e78f168e0")}</p>
        <div className="installed-models"><h4>{msg("m_02c92a4f8383b3d1")}</h4><small>{msg("m_c5662180075f5b53")}{bytes(installedSize)}{diskFreeGb !== null ? msg("m_75d35ad141d9edb8", { value0: (bytes(selected.diskFree)) }) : ""}</small>{recentModels.length > 0 && <div className="actions recent-models"><span>{msg("m_30ea5c68fcf050e1")}</span>{recentModels.map((name) => <button key={name} className={model === name ? "selected" : ""} onClick={() => setModel(name)}>{name}</button>)}</div>}{installed.map((item) => <div className={model === item.name ? "installed-model selected" : "installed-model"} key={item.name}><button onClick={() => setModel(item.name)}><strong>{item.name}</strong><small>{bytes(item.size)}</small></button><button aria-pressed={!!selected.favorites?.includes(item.name)} title={msg("m_16729756506a3363")} disabled={busy} onClick={() => update("model:favorite", { id: selected.id, model: item.name })}>{selected.favorites?.includes(item.name) ? msg("m_6406de262ff20222") : msg("m_696981955d8138cd")}</button><button disabled={busy} onClick={async () => { if (window.confirm(`${item.name} delete the model from Ollama?`)) await update("model:remove", { id: selected.id, model: item.name }); }}>{msg("m_f698e9b40f9f0d1c")}</button></div>)}{!selected.models?.length && <p className="empty-state">{msg("m_c1575426c7cc73ed")}</p>}</div>
        <section className="local-model-memory">
          <div className="local-tools-heading"><h4>{msg("m_efbf14bafe7801bc")}</h4><button disabled={busy} onClick={() => update("model:loaded", { id: selected.id })}>{msg("m_f52f16c1a55d517b")}</button></div>
          <label>{msg("m_a4e438f69ec7db5b")}<select value={selected.keepAlive || "0"} onChange={(event) => update("model:keep-alive", { id: selected.id, value: event.target.value })}>{keepAliveOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <p>{msg("m_76feac368b86abf8")}</p>
          {selected.loaded?.map((item) => <div className="installed-model" key={item.name}><span><strong>{item.name}</strong><small>{item.sizeVram ? msg("m_4bd3550db620fbc0", { value0: (bytes(item.sizeVram)) }) : msg("m_a43731a001a61914")}</small></span><button disabled={busy} onClick={() => update("model:unload", { id: selected.id, model: item.name })}>{msg("m_028b621b8aeec36c")}</button></div>)}
          {selected.loaded && !selected.loaded.length && <p className="empty-state">{msg("m_686c63b3f6e9ba4a")}</p>}
        </section>
        {model && <section className="project-model-defaults"><h4>{msg("m_2bbd3c7ad107f7e8")}</h4><p>{msg("m_7969b452b1a382f8")}<strong>{model}</strong>{msg("m_fd6adf35f2ad6449")}</p><div className="actions">{[["review", "Code review"], ["debug", "Debugging"], ["docs", "Documentation"]].map(([purpose, label]) => <button className={defaults[purpose]?.model === model && defaults[purpose]?.endpointId === selected.id ? "selected" : ""} key={purpose} disabled={busy} onClick={() => update("model:project-default", { projectId: project, endpointId: selected.id, model, purpose })}>{label}</button>)}</div></section>}
        <details className="local-context-actions"><summary>{msg("m_3c95a33d34d8d180")}</summary><p>{msg("m_30adb8b00d173a27")}</p>{recentRuns.map((run) => <button key={run.id} onClick={() => { const debug = defaults.debug; if (debug?.endpointId === selected.id && selected.models?.some((item) => item.name === debug.model)) setModel(debug.model); setPrompt(`Explain the ${run.name || "command"} review the output in English. Write the likely cause of the error, the first verification step and the suggested fix as bullet points.\n\n${run.output.slice(-14000)}`); }}>“{run.name || msg("m_7a0b514ce14e2867")}{msg("m_209fc50d016a63bf")}</button>)}{!recentRuns.length && <p className="empty-state">{msg("m_0f950513123c5325")}</p>}</details>
        <details className="local-context-actions" onToggle={(event) => { if (event.currentTarget.open && !files && project) call("project:scan", { projectId: project }).then((result) => setFiles(result?.files || [])); }}><summary>{msg("m_26ccba24ec950df3")}</summary><p>{msg("m_2e6491d8fac85fcf")}</p>
          <input placeholder={msg("m_c6c165fd7dfecee6")} value={fileFilter} onChange={(event) => setFileFilter(event.target.value)} />
          <select aria-label={msg("m_9cecd7340f24d87e")} value={filePath} onChange={(event) => setFilePath(event.target.value)}><option value="">{files ? msg("m_8622b674942aafb5") : msg("m_becafc5247df64e7")}</option>{matchingFiles.map((relative) => <option key={relative} value={relative}>{relative}</option>)}</select>
          <div className="actions"><button disabled={!filePath} onClick={() => prepareFile("explain")}>{msg("m_1d3e06048fb83b57")}</button><button disabled={!filePath} onClick={() => prepareFile("tests")}>{msg("m_7f12a0e5510c3e55")}</button></div>
        </details>
        <form className="stack-form" onSubmit={async (event) => {
          event.preventDefault(); if (busy) return;
          setBusy(true); setResponse("");
          try { const result = await call("model:generate", { id: endpoint, projectId: project, model, prompt }); if (result) setResponse(result.response); await refresh(); }
          finally { setBusy(false); }
        }}>
          <label>{msg("m_d7bee95a0ea75bee")}<select aria-label={msg("m_d7bee95a0ea75bee")} required value={model} onChange={(event) => setModel(event.target.value)}><option value="">{msg("m_63ef7a262bb65d40")}</option>{selected.models?.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
          <label>{msg("m_64078160e58c601b")}<textarea required maxLength={16000} value={prompt} onChange={(event) => setPrompt(event.target.value)} /></label>
          <p>{msg("m_25136e8d1bce3565")}</p>
          <button disabled={busy || !project || !model}>{busy ? msg("m_ef23afd8aa329518") : msg("m_ef3e1ffd38fdfe76")}</button>
        </form>
      </section>
    </>}
    {state.modelRuns?.filter((run) => run.status === "running" && run.projectId === project).map((run) => <p key={run.id}>{run.model}{msg("m_1c643f1c46e4e17f")} <button onClick={() => update("model:cancel", { id: run.id })}>{msg("m_6fb54b46d82dae55")}</button></p>)}
    {response && <section><h3>{msg("m_4189b44257999c58")}</h3><pre className="agent-output">{response}</pre><p>{msg("m_e3d85bee105b488d")}</p></section>}
    <h3>{msg("m_d5f51aee479b0590")}</h3>
    {state.modelRuns?.filter((run) => run.projectId === project).slice().reverse().map((run) => <div className="domain-row" key={run.id}><div><strong>{run.model} · {run.status}</strong><small>{new Date(run.startedAt).toLocaleString(locale)} · {run.id}</small>{run.error && <small>{run.error}</small>}</div></div>)}
  </section>;
}
