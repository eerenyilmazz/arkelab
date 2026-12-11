import { msg, locale } from './i18n.mjs';
import React, { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ExternalLink, GitPullRequest, Plus, RefreshCw, Smartphone, SquareKanban, X } from "lucide-react";
import { JiraQueue } from "./jira-queue.jsx";
import { JiraTasks } from "./jira-tasks.jsx";
import { MobileAccess } from "./mobile-control.jsx";
import { GithubProjects } from "./github-projects.jsx";
import "./integrations-page.css";

const ago = (value) => {
  if (!value) return "Not synced yet";
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60000);
  return minutes < 1 ? "Synced just now" : minutes < 60 ? minutes + " synced min ago" : minutes < 1440 ? Math.round(minutes / 60) + " synced h ago" : new Date(value).toLocaleDateString(locale) + " synced";
};
const OPEN_OUTBOX = ["queued", "sending", "uncertain", "conflict", "blocked"];
const OUTBOX_LABELS = { queued: "Waiting to send", sending: "Result must be verified", uncertain: "Result uncertain", conflict: "Conflict", blocked: "Engellendi" };
const CATEGORY = { new: ["To do", "todo"], indeterminate: ["In progress", "doing"], done: ["Done", "done"] };

// Connection state in one word: off, error or connected.
function Status({ connection: c }) {
  const [label, tone] = !c.ui ? ["Closed", "off"] : c.error ? [c.error.temporary ? "Temporary error" : "Error", "bad"] : ["Connected", "ok"];
  return <span className={"svc-status " + tone}>{label}</span>;
}

function CardHead({ icon, title, meta, connection, onSync, busy }) {
  return (
    <header className="svc-head">
      <span className="svc-icon">{icon}</span>
      <div className="svc-title">
        <strong>{title}</strong>
        <small>{meta}</small>
      </div>
      {connection && <Status connection={connection} />}
      {connection && onSync && <button type="button" className="svc-icon-button" aria-label={msg("m_f9e4652d87edb4ac")} title={msg("m_f9e4652d87edb4ac")} disabled={busy || !connection.ui} onClick={onSync}><RefreshCw size={14} className={busy ? "spin" : ""} /></button>}
    </header>
  );
}

function Problem({ connection: c }) {
  if (!c.error) return null;
  return <p className="svc-alert" role="alert"><AlertTriangle size={14} />{c.error.message}<span>{c.error.temporary ? msg("m_fe8d0070cea5e8ac") : msg("m_816898bc96221a96")}</span></p>;
}

// Rarely used tools stay folded under the card.
function More({ children, label = "Advanced" }) {
  return <details className="svc-more"><summary><ChevronDown size={14} />{label}</summary><div>{children}</div></details>;
}

function JiraCard({ connection: c, state, project, call, update }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const issues = c.cache?.issues || [];
  const counts = Object.fromEntries(Object.keys(CATEGORY).map((key) => [key, issues.filter((issue) => issue.category === key).length]));
  const pending = (c.outbox || []).filter((item) => OPEN_OUTBOX.includes(item.status));
  const recent = [...issues].sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || ""))).slice(0, 5);
  const site = c.site?.replace(/\/$/, "");
  return (
    <article className="svc-card">
      <CardHead icon={<SquareKanban size={18} />} title={msg("m_078df6edfd96ba73") + c.projectKey} meta={[c.projectName, c.accountName, ago(c.lastSync)].filter(Boolean).join(" · ")} connection={c} busy={busy} onSync={() => run(() => update("integration:sync", { id: c.id }))} />
      <Problem connection={c} />
      <div className="svc-stats">
        {Object.entries(CATEGORY).map(([key, [label, tone]]) => <div key={key} className={"svc-stat " + tone}><strong>{counts[key]}</strong><small>{label}</small></div>)}
        <div className={"svc-stat" + (pending.length ? " warn" : "")}><strong>{pending.length}</strong><small>{msg("m_4001bf8da66bc01f")}</small></div>
      </div>
      {recent.length > 0 && (
        <ul className="svc-list">
          {recent.map((issue) => (
            <li key={issue.key}>
              <a href={site + "/browse/" + issue.key} target="_blank" rel="noreferrer"><code>{issue.key}</code><span>{issue.title}</span></a>
              <span className={"svc-chip " + (CATEGORY[issue.category]?.[1] || "")}>{issue.status}</span>
            </li>
          ))}
        </ul>
      )}
      {c.cache?.incomplete && <small className="svc-note">{msg("m_d396a1e32b8be29d")}</small>}
      {pending.length > 0 && (
        <div className="svc-pending">
          <h4>{msg("m_de923d42917b6904")}</h4>
          {pending.map((item) => (
            <div key={item.id} className="svc-pending-row">
              <span><strong>{item.type === "create" ? msg("m_669433c10d29be78") + item.title : item.key + " · " + item.from + " → " + item.to}</strong><small>{OUTBOX_LABELS[item.status]}{item.message ? " · " + item.message : ""}</small></span>
              {["queued", "sending", "uncertain"].includes(item.status) && <button type="button" disabled={busy || !c.ui} onClick={() => run(() => update("jira:execute", { id: c.id, operationId: item.id }))}>{item.status === "queued" ? msg("m_f269b8b9af62a460") : msg("m_f16fd63841a95ff3")}</button>}
              {["queued", "conflict", "blocked"].includes(item.status) && <button type="button" className="svc-icon-button" aria-label={msg("m_dad139588dfc9ec8")} disabled={busy || !c.ui} onClick={() => run(() => update("jira:cancel", { id: c.id, operationId: item.id }))}><X size={14} /></button>}
            </div>
          ))}
        </div>
      )}
      <footer className="svc-foot">
        <button type="button" disabled={busy || !c.ui} onClick={() => run(() => update("integration:verify-existing", { id: c.id }))}>{msg("m_ac1b188f5f9718b4")}</button>
        <button type="button" onClick={() => update("integration:toggle", { id: c.id, enabled: !c.ui })}>{c.ui ? msg("m_c9bcb8f3fa123ff0") : msg("m_bc0e2f7159f11360")}</button>
        {site && <a className="svc-link" href={site + "/jira/software/projects/" + c.projectKey} target="_blank" rel="noreferrer">{msg("m_d7600cc98110ac9b")}<ExternalLink size={12} /></a>}
      </footer>
      <More label="Advanced Jira operations">
        <JiraQueue connection={c} call={call} update={update} />
        <JiraTasks key={c.id + project} connection={c} {...{ state, project, call, update }} />
      </More>
    </article>
  );
}

// connection.auto: no saved connection; the project's GitHub remote read through the signed-in GitHub CLI.
function GitHubCard({ connection: c, update, refresh }) {
  const [busy, setBusy] = useState(false);
  const pulls = c.cache?.pulls || [], runs = c.cache?.runs || [];
  const failing = runs.filter((item) => item.conclusion === "failure").length;
  const sync = async () => { setBusy(true); try { await (c.auto ? refresh() : update("integration:sync", { id: c.id })); } finally { setBusy(false); } };
  return (
    <article className="svc-card">
      <CardHead icon={<GitPullRequest size={18} />} title={msg("m_b253866b0680fe8c") + c.repo} meta={(c.auto ? "With GitHub CLI · " : "") + ago(c.lastSync)} connection={c} busy={busy} onSync={sync} />
      <Problem connection={c} />
      <div className="svc-stats">
        <div className="svc-stat"><strong>{pulls.length}{c.cache?.incomplete ? "+" : ""}</strong><small>{msg("m_994eaec3c5bd51de")}</small></div>
        <div className="svc-stat"><strong>{runs.filter((item) => item.status !== "completed").length}</strong><small>{msg("m_bf204354872b6358")}</small></div>
        <div className={"svc-stat" + (failing ? " bad" : "")}><strong>{failing}</strong><small>{msg("m_4e3b8c5c717d85e2")}</small></div>
      </div>
      {pulls.length > 0 && <ul className="svc-list">{pulls.slice(0, 5).map((pull) => <li key={pull.number}><a href={pull.url} target="_blank" rel="noreferrer"><code>#{pull.number}</code><span>{pull.title}</span></a><span className="svc-chip">{pull.draft ? msg("m_abab700537226946") : msg("m_bbb1132f30f1770b")}</span></li>)}</ul>}
      {runs.length > 0 && <ul className="svc-list">{runs.slice(0, 5).map((item) => { const tone = item.status !== "completed" ? "doing" : item.conclusion === "success" ? "done" : item.conclusion === "failure" ? "bad" : ""; return <li key={item.id}><a href={item.url} target="_blank" rel="noreferrer"><code>{msg("m_fe8ee15bb86d27a7")}</code><span>{item.name}</span></a><span className={"svc-chip " + tone}>{item.status !== "completed" ? msg("m_d344e67ff4af9820") : item.conclusion === "success" ? msg("m_06942e808a971e59") : item.conclusion === "failure" ? msg("m_f0873175a8812f94") : item.conclusion || item.status}</span></li>; })}</ul>}
      <footer className="svc-foot">
        {!c.auto && <button type="button" onClick={() => update("integration:toggle", { id: c.id, enabled: !c.ui })}>{c.ui ? msg("m_c9bcb8f3fa123ff0") : msg("m_bc0e2f7159f11360")}</button>}
        <a className="svc-link" href={"https://github.com/" + c.repo} target="_blank" rel="noreferrer">{msg("m_3fbe6c9613ebfa0a")}<ExternalLink size={12} /></a>
      </footer>
    </article>
  );
}

// An unconnected service is a card with one button; the form opens inside it.
function Connect({ type, project, call, update }) {
  const [open, setOpen] = useState(false),
    [site, setSite] = useState(""),
    [email, setEmail] = useState(""),
    [projectKey, setKey] = useState(""),
    [repo, setRepo] = useState(""),
    [token, setToken] = useState(""),
    [verified, setVerified] = useState(null),
    [busy, setBusy] = useState(false);
  const jira = type === "jira";
  const reset = (set) => (event) => { set(event.target.value); setVerified(null); };
  const save = async (event) => {
    event.preventDefault();
    if (await update("integration:save", { projectId: project, type, site, email, projectKey, repo, token, expectedAccountId: verified?.accountId, expectedProjectId: verified?.projectId })) { setToken(""); setVerified(null); setOpen(false); }
  };
  const verify = async () => { setBusy(true); try { setVerified(await call("integration:verify", { projectId: project, site, email, projectKey, token })); } finally { setBusy(false); } };
  return (
    <article className={"svc-card svc-empty" + (open ? " open" : "")}>
      <CardHead icon={jira ? <SquareKanban size={18} /> : <GitPullRequest size={18} />} title={jira ? msg("m_8b9b0b3f792de8a6") : msg("m_f911e414cf6bdfc5")} meta={jira ? "The task board works together with Jira issues." : "Open PRs and CI status."} />
      {!open ? <button type="button" className="primary" disabled={!project} onClick={() => setOpen(true)}><Plus size={14} />{jira ? msg("m_c7411584fd84155e") : msg("m_260897ba171403c1")}</button> : (
        <form className="svc-form" onSubmit={save}>
          {jira ? <>
            <label>{msg("m_ab018e137b91f726")}<input type="url" placeholder={msg("m_584694acee9884cd")} value={site} disabled={busy} onChange={reset(setSite)} required /></label>
            <div className="svc-form-row">
              <label>{msg("m_25a4f3d46f4406c4")}<input type="email" value={email} disabled={busy} onChange={reset(setEmail)} required /></label>
              <label>{msg("m_a646c70b3c6238cf")}<input placeholder={msg("m_83c8bf0f78cf5e44")} value={projectKey} disabled={busy} onChange={(event) => { setKey(event.target.value.toUpperCase()); setVerified(null); }} required /></label>
            </div>
          </> : <label>{msg("m_582095fbe4c349d0")}<input placeholder={msg("m_af1156fc42e0e455")} value={repo} disabled={busy} onChange={(event) => setRepo(event.target.value)} required /></label>}
          <label>{msg("m_7af6570a6be5fa8c")}{jira && <button type="button" className="svc-inline-link" onClick={() => call("jira:token-page")}>{msg("m_737ed374c1937925")}<ExternalLink size={11} /></button>}<input type="password" autoComplete="off" value={token} disabled={busy} onChange={reset(setToken)} required /></label>
          {verified && <p className="svc-ok" role="status">{msg("m_541dd9fc51587fde")}{verified.accountName} · {verified.projectKey} ({verified.projectName})</p>}
          <div className="svc-form-actions">
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setToken(""); setVerified(null); }}>{msg("m_39a8d28c1c6b8f0c")}</button>
            {jira && !verified ? <button type="button" className="primary" disabled={busy || !site || !email || !projectKey || !token} onClick={verify}>{busy ? msg("m_bb519ae64f74b470") : msg("m_4e8b339e360e77e3")}</button> : <button className="primary" disabled={busy}>{msg("m_c1fe2ecdff02ec1d")}</button>}
          </div>
          <small className="svc-note">{msg("m_bd314cfa533e5f13")}</small>
        </form>
      )}
    </article>
  );
}

function ProjectGithubSummary({ project, call, update }) {
  const [github, setGithub] = useState(undefined);
  const read = async (refresh = false) => {
    const value = await call("github:auto", { projectId: project, refresh }, true);
    return value?.available ? { id: "auto", auto: true, ui: true, repo: value.repo, cache: value.cache, lastSync: value.lastSync } : null;
  };

  useEffect(() => {
    if (!project) return;
    let active = true;
    read().then(value => { if (active) setGithub(value); });
    return () => { active = false; };
  }, [project]);

  if (project && github === undefined) return <article className="svc-card" role="status">
    <CardHead icon={<GitPullRequest size={18} />} title={msg("m_f911e414cf6bdfc5")} meta={msg("m_1187ee5ebeae6d77")} />
  </article>;
  if (!github) return <Connect type="github" {...{ project, call, update }} />;
  return <GitHubCard connection={github} update={update} refresh={async () => {
    const value = await read(true);
    if (value) setGithub(value);
  }} />;
}

export function IntegrationsPage({ state, project, update, call }) {
  const [tab, setTab] = useState("services");
  const connections = (state.integrations || []).filter((c) => c.projectId === project);
  const projectName = state.projects?.find((p) => p.id === project)?.name;
  const jira = connections.filter(connection => connection.type === "jira");
  const github = connections.filter(connection => connection.type === "github");
  return (
    <section className="domain-page svc-page">
      <header className="svc-page-head">
        <nav className="svc-tabs" aria-label={msg("m_0f00dafb67cb9396")}>
          <button type="button" aria-pressed={tab === "services"} onClick={() => setTab("services")}><SquareKanban size={14} />{msg("m_f7509b4a4ff85e88")}</button>
          <button type="button" aria-pressed={tab === "mobile"} onClick={() => setTab("mobile")}><Smartphone size={14} />{msg("m_b4964e6e81352bb2")}</button>
        </nav>
        {tab === "services" && <p className="svc-lead">{projectName ? projectName + msg("m_b4c98b1ab659ac08") : msg("m_39dcf10c9ca3e957")}</p>}
      </header>
      {tab === "mobile" ? <MobileAccess state={state} call={call} /> : (
        <div className="svc-grid" key={project}>
          <div className="svc-column">
            {project && <GithubProjects call={call} selected={project} projects={state.projects}
              refresh={() => update("state")}
              setMobile={(projectId, enabled) => update("project:mobile-access", { projectId, enabled })} />}
            {github.length
              ? github.map(connection => <GitHubCard key={connection.id} connection={connection} update={update} />)
              : <ProjectGithubSummary {...{ project, call, update }} />}
          </div>
          <div className="svc-column">
            {jira.length
              ? jira.map(connection => <JiraCard key={connection.id} connection={connection} {...{ state, project, call, update }} />)
              : <Connect type="jira" {...{ project, call, update }} />}
          </div>
        </div>
      )}
    </section>
  );
}
