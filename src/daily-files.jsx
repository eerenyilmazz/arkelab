import { msg } from "./i18n.mjs";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CircleDot, Code2, ExternalLink, FileCode2, FilePlus2, FileText, Play, RefreshCw, Search, Settings2, Square, TerminalSquare } from "lucide-react";
import "./daily-files.css";

// What a script is for, read from its name: the colour of its card.
const scriptKind = (name) => (/^(dev|start|serve|preview|watch)/.test(name) ? "run" : /(test|verify|lint|check|typecheck)/.test(name) ? "check" : /(build|pack|compile|bundle|dist|release)/.test(name) ? "build" : "other");
// File groups for the list's filter.
const fileKind = (path) => {
  const ext = path.split(".").pop().toLowerCase();
  if (/^(md|mdx|txt|rst)$/.test(ext)) return "docs";
  if (/^(json|ya?ml|toml|lock|ini|env|plist|xml)$/.test(ext) || /(^|\/)\.[^/]+$/.test(path)) return "config";
  return "code";
};
const KIND_ICON = { code: Code2, docs: FileText, config: Settings2 };

const draftMemory = new Map();

export function DailyFiles({ project, state, call, refresh, onAdvanced }) {
  const [scan, setScan] = useState(null),
    [file, setFile] = useState(null),
    [fileFilter, setFileFilter] = useState(""),
    [query, setQuery] = useState(""),
    [results, setResults] = useState(null),
    [newPath, setNewPath] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const draftKey = `arkelab.file-drafts.${state.profile?.id || "default"}.${project}`;
  const [drafts, setDrafts] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(draftKey) || "{}");
    } catch {
      return draftMemory.get(draftKey) || {};
    }
  });
  const fileRequest = useRef(0), draftRef = useRef(drafts);
  const storeDrafts = (next) => {
    draftRef.current = next;
    draftMemory.set(draftKey, next);
    setDrafts(next);
    try {
      localStorage.setItem(draftKey, JSON.stringify(next));
    } catch {
      setNotice("The draft could only be kept in the open app. Save the file before closing the app.");
    }
  };
  useLayoutEffect(() => {
    if (!file) return;
    const next = { ...draftRef.current };
    if (file.content !== (file.baseContent ?? "")) next[file.path] = file;
    else delete next[file.path];
    storeDrafts(next);
  }, [file]);
  useEffect(() => {
    let active = true;
    setFile(null); setScan(null); setResults(null); setNotice("");
    if (project) call("project:scan", { projectId: project }).then((result) => active && setScan(result));
    return () => { active = false; fileRequest.current++; };
  }, [project]);
  const runs = state.runs?.filter((r) => r.projectId === project).slice().reverse() || [];
  useEffect(() => {
    if (!runs.some((r) => r.status === "running")) return;
    const timer = setInterval(refresh, 1500);
    return () => clearInterval(timer);
  }, [project, runs.some((r) => r.status === "running")]);
  const open = async (relative) => {
    const ticket = ++fileRequest.current;
    const result = await call("file:read", { projectId: project, path: relative });
    if (result && ticket === fileRequest.current) {
      setFile(draftRef.current[relative] || { ...result, baseContent: result.content });
      setNotice("");
    }
  };
  const save = async () => {
    const result = await call("file:write", { projectId: project, ...file });
    if (!result) return;
    setFile({ ...result, baseContent: result.content });
    setNotice("File saved to disk.");
    setScan(await call("project:scan", { projectId: project }));
  };
  const [group, setGroup] = useState("all"), [creating, setCreating] = useState(false);
  const all = scan?.files || [];
  const files = all.filter((relative) => (group === "all" || fileKind(relative) === group) && relative.toLocaleLowerCase().includes(fileFilter.toLocaleLowerCase()));
  const lastRun = (name) => runs.find((run) => run.name === name || run.script === name);
  const run = async (name) => { setBusy(true); try { await call("recipe:run", { projectId: project, script: name }); await refresh(); } finally { setBusy(false); } };
  const rescan = async () => setScan(await call("project:scan", { projectId: project }));
  const scripts = Object.entries(scan?.scripts || {});
  return <section className="df">
    <header className="df-intro">
      <div>
        <h2>{msg("m_7d556bc689034d35")}</h2>
        <p>{msg("m_4808830e8b56b83b")}</p>
      </div>
      {project && scan && <div className="df-intro-actions">
        <button type="button" onClick={rescan}><RefreshCw size={14} />{msg("m_ac82b13abb2a500d")}</button>
        <button type="button" className="primary" aria-expanded={creating} onClick={() => setCreating(!creating)}><FilePlus2 size={14} />{msg("m_ba848ef2488d8578")}</button>
      </div>}
    </header>
    {!!Object.keys(drafts).length && <section className="df-callout">
      <p role="status">{msg("m_e346ede117d04306")}</p>
      <div>{Object.keys(drafts).map((relative) => <button type="button" key={relative} onClick={() => { fileRequest.current++; setFile(draftRef.current[relative]); }}>{msg("m_b69f7db7a5f8e915")}{relative}</button>)}</div>
    </section>}
    {!project ? <p className="df-empty">{msg("m_d6a916b4a85fe961")}</p> : !scan ? <p className="df-empty" role="status">{msg("m_86f100d52fab526c")}</p> : <>
      <section className="df-section">
        <header className="df-head"><span className="df-badge" data-kind="run"><TerminalSquare size={15} /></span><div><h3>{msg("m_2b70d6557d73bfdd")}</h3><p>{msg("m_95d24c7eb5d85ce6")}</p></div></header>
        {scripts.length ? <div className="df-commands">{scripts.map(([name, command], n) => {
          const last = lastRun(name);
          return <article key={name} className="df-command" data-kind={scriptKind(name)} style={{ "--n": n }}>
            <h4>{name}</h4>
            <code title={command}>{command}</code>
            <footer>
              <small>{last ? <><CircleDot size={10} data-status={last.status} />{last.status}</> : msg("m_d8897bfd9792ff6b")}</small>
              <button type="button" disabled={busy} onClick={() => run(name)}><Play size={12} />{busy ? msg("m_29f409509207f6b0") : msg("m_79ef801ff99f8018")}</button>
            </footer>
          </article>;
        })}</div> : <p className="df-empty">{msg("m_7c5d557459e1de63")}</p>}
        <div className="df-runs">
          <h4>{msg("m_ca9ab4ae6f8524db")}</h4>
          {!runs.length && <p>{msg("m_d04cd195898ed397")}</p>}
          {runs.slice(0, 6).map((item) => <details key={item.id} className="df-run" data-status={item.status}>
            <summary><i />{item.name}<small>{item.status}</small>{item.status === "running" && <button type="button" onClick={async (event) => { event.preventDefault(); await call("recipe:cancel", { id: item.id }); refresh(); }}><Square size={11} />{msg("m_5769a8f8aecd479c")}</button>}</summary>
            <pre>{item.output || msg("m_6cda494d9964e179")}</pre>
          </details>)}
        </div>
      </section>
      <section className="df-section">
        <header className="df-head"><span className="df-badge" data-kind="code"><FileCode2 size={15} /></span><div><h3>{msg("m_36e14d97cfd96356")}</h3><p>{files.length}/{all.length}{msg("m_87c8aacffa903236")}{scan.truncated ? msg("m_b868327dbdf80667") : ""}</p></div></header>
        {creating && <form className="df-create" onSubmit={(e) => { e.preventDefault(); fileRequest.current++; setFile(draftRef.current[newPath] || { path: newPath, content: "", hash: null, baseContent: "" }); setNewPath(""); setCreating(false); }}>
          <input aria-label={msg("m_403eee68cc831b53")} placeholder={msg("m_afc0e60a9db883bc")} value={newPath} onChange={(e) => setNewPath(e.target.value)} required autoFocus />
          <button className="primary">{msg("m_ba848ef2488d8578")}</button>
        </form>}
        <div className="df-workspace">
          <aside className="df-list" aria-label={msg("m_d5c678fae8f4c8bf")}>
            <label className="df-find"><Search size={14} /><span className="sr-only">{msg("m_b49f7ddf0914eab1")}</span><input aria-label={msg("m_b49f7ddf0914eab1")} value={fileFilter} onChange={(e) => setFileFilter(e.target.value)} placeholder={msg("m_4dcfc65729dc85b7")} /></label>
            <div className="df-groups" role="group" aria-label={msg("m_939fff63bb7c8f90")}>{[["all", "All"], ["code", "Source"], ["docs", "Document"], ["config", "Setting"]].map(([id, label]) => <button type="button" key={id} aria-pressed={group === id} onClick={() => setGroup(id)}>{label}</button>)}</div>
            <div className="df-files">
              {files.map((relative) => { const Icon = KIND_ICON[fileKind(relative)]; const slash = relative.lastIndexOf("/"); return <button type="button" className={file?.path === relative ? "selected" : ""} key={relative} title={relative} onClick={() => open(relative)}><Icon size={13} /><span>{relative.slice(slash + 1)}</span>{slash > 0 && <small>{relative.slice(0, slash)}</small>}</button>; })}
              {!files.length && <p className="df-empty">{msg("m_87de1eef55b98f4c")}</p>}
            </div>
          </aside>
          <section className="df-editor">
            {file ? <>
              <header className="df-editor-head"><div><h2>{file.path}</h2><small data-dirty={file.content !== file.baseContent || undefined}>{file.content === file.baseContent ? msg("m_0ed1d2d0902116f3") : msg("m_6c32443bc58230d6")}</small></div><div className="actions"><button type="button" className="primary" onClick={save}>{msg("m_113e036f5ed3438c")}</button><button type="button" disabled={!file.hash} onClick={() => call("editor:open", { projectId: project, path: file.path })}><ExternalLink size={13} />{msg("m_c080f0e45fec536f")}</button></div></header>
              <label className="df-editor-field"><span className="sr-only">{msg("m_0e01d730957c9f0f")}</span><textarea className="df-source" aria-label={msg("m_0e01d730957c9f0f")} spellCheck={false} value={file.content} onChange={(e) => setFile({ ...file, content: e.target.value })} /></label>
            </> : <div className="df-placeholder"><FileCode2 size={26} /><h2>{msg("m_40b44b05c641599e")}</h2><p>{msg("m_4fefea5f33b7976d")}</p></div>}
          </section>
        </div>
      </section>
      <section className="df-section df-search-section">
        <header className="df-head"><span className="df-badge" data-kind="check"><Search size={15} /></span><div><h3>{msg("m_75b4bca9a3416fe2")}</h3><p>{msg("m_187fd99298e5bc8b")}</p></div></header>
        <form className="df-search" onSubmit={async (e) => { e.preventDefault(); setResults(await call("context:search", { projectId: project, query })); }}><input aria-label={msg("m_48bd9002caefb7b4")} placeholder={msg("m_f4bc0593e7c98d92")} value={query} onChange={(e) => setQuery(e.target.value)} minLength={2} required /><button>{msg("m_17233932ffda3493")}</button></form>
        {results && <div className="df-results"><small>{results.results.length}{msg("m_53c79d1337910882")}</small>{results.results.map((item, i) => <button type="button" key={i} className="search-result" onClick={() => open(item.file)}><strong>{item.file}:{item.line}</strong><span>{item.text}</span></button>)}</div>}
      </section>
    </>}
    {notice && <p className="df-notice" role="status">{notice}</p>}
    <details className="workflow-details"><summary>{msg("m_872907916d6865e6")}</summary><p>{msg("m_b8683017e3c36a70")}</p><button onClick={onAdvanced}>{msg("m_1a5e32a6c6ae19e1")}</button></details>
  </section>;
}
