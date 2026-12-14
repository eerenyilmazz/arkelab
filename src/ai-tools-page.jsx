import { msg } from "./i18n.mjs";
import React, { useEffect, useState, useRef } from "react";
import { ToolScopes } from "./tool-scopes.jsx";
import { AgentPolicyStats } from "./agent-policy-stats.jsx";
import { CompanyResourceMap } from './company-resource-map.jsx';
import './company-resource-map.css';

const AGENTS = [["claude", "Claude"], ["codex", "Codex"], ["gemini", "Gemini"]];
// One generic hook event list; Gemini names the same moments differently.
const HOOK_EVENTS = [["SessionStart", "When the session starts"], ["PreToolUse", "Before a tool runs"], ["PostToolUse", "After a tool runs"], ["Stop", "When the agent finishes the job"]];
const GEMINI_EVENT = { PreToolUse: "BeforeTool", PostToolUse: "AfterTool", Stop: "AfterAgent" };
const MCP_PRESETS = [
  { label: "Playwright (use the browser)", name: "playwright", transport: "stdio", command: "npx", args: "@playwright/mcp@latest" },
  { label: "Context7 (current library docs)", name: "context7", transport: "stdio", command: "npx", args: "-y\n@upstash/context7-mcp" },
];
const KINDS = [
  { id: "skill", title: "Skill", what: "An instruction that teaches the agent how to do a job.", use: "If there is a repeated expertise or method: code review order, design principles, test method.", care: "The agent loads it only for the related task; write it short and clear, otherwise it costs tokens." },
  { id: "hook", title: "Hook", what: "A command that runs by itself on a specific event.", use: "A check that must hold whatever the agent does: task gate, formatting, logging.", care: "Runs a command on your computer. Only add a command you trust; a broken hook can break the session." },
  { id: "mcp", title: "MCP server", what: "A connection that gives the agent access to an external tool or service (browser, database, Jira etc.).", use: "If the agent needs to reach a system it can't reach on its own.", care: "Gives the agent that service's permission. Choose a trusted source; don't write secret keys into the file in plain text." },
];
const TAB_PURPOSE = {
  map: "Shows the company, template, role and tool chain for this project. You don't make changes here, you just see what applies.",
  catalog: "Turn ready-made tools on/off for the project or ArkeLab-wide. To add a new tool go to the Add screen.",
  add: "Add once and all the agents you choose use it. ArkeLab writes to each agent's own file; you preview first, nothing is written without approval.",
  installed: "Shows the skills, hooks and MCP attached to the project; you can remove them or undo the last change.",
};

// Orientation page: what each tool kind is for, what exists now, and the order of steps.
function Guide({ data, provider, catalogTools, globalTools, onAdd }) {
  const counts = { skill: data?.skills?.length, hook: data?.hooks?.length, mcp: data?.servers?.length };
  const on = catalogTools.filter((item) => item.state === "on").length;
  return (
    <section className="ai-tools-guide">
      <ol className="ai-tools-flow">
        <li><b>1</b><strong>{msg("m_f560a85f28c085ec")}</strong><span>{msg("m_95a276c83869708d")}</span></li>
        <li><b>2</b><strong>{msg("m_0bd4e72a3bbf16e9")}</strong><span>{msg("m_bd4db9e2b941fd51")}</span></li>
        <li><b>3</b><strong>{msg("m_d53de3f3919560d3")}</strong><span>{msg("m_c8ad843fd36e39ed")}</span></li>
        <li><b>4</b><strong>{msg("m_59fb811a77732134")}</strong><span>{msg("m_fe34b9552496a86d")}</span></li>
      </ol>
      <div className="ai-tools-cards">
        {KINDS.map((kind) => (
          <article key={kind.id} className="ai-tools-card">
            <h3>{kind.title}</h3>
            <p><strong>{msg("m_dbc297988d0c52f1")}</strong> {kind.what}</p>
            <p><strong>{msg("m_05de69174a845e78")}</strong> {kind.use}</p>
            <p><strong>{msg("m_dedc91f83a05d25d")}</strong> {kind.care}</p>
            <p className="ai-tools-count">{counts[kind.id] === undefined ? msg("m_1187ee5ebeae6d77") : msg("m_1f26dea65288d447", { value0: (provider), value1: (counts[kind.id]) })}</p>
            <button type="button" className="primary" onClick={() => onAdd(kind.id)}>{kind.title}{msg("m_1673bc42b37ee781")}</button>
          </article>
        ))}
      </div>
      <p className="ai-tools-summary">{msg("m_54c9bdb77e9a638f")}{on}{msg("m_a6aed774dd2cc8b2")}{globalTools.filter((item) => item.state === "on").length}{msg("m_e0a3e8dd93e38a51")}</p>
    </section>
  );
}

export function AiToolsPage({ project, projectName, globalNotes, call, onOpenCompany }) {
  const [tab, setTab] = useState("guide"),
    [provider, setProvider] = useState("claude"),
    [data, setData] = useState(null),
    [company, setCompany] = useState(null),
    [brief, setBrief] = useState(null),
    [catalogTools, setCatalogTools] = useState([]),
    [globalTools, setGlobalTools] = useState([]),
    [workflows, setWorkflows] = useState([]),
    [plans, setPlans] = useState([]),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [kind, setKind] = useState("skill"),
    [targets, setTargets] = useState({ claude: true, codex: true, gemini: true }),
    [name, setName] = useState(""),
    [description, setDescription] = useState(""),
    [content, setContent] = useState(""),
    [event, setEvent] = useState("SessionStart"),
    [matcher, setMatcher] = useState(""),
    [command, setCommand] = useState(""),
    [transport, setTransport] = useState("http"),
    [url, setUrl] = useState(""),
    [args, setArgs] = useState("");
  const generation = useRef(0);

  useEffect(() => {
    let live = true;
    if (!project) return undefined;
    Promise.all([
      call("company:catalog", {}, true),
      call("company:brief", { projectId: project }, true),
      call("tool-scopes:view", { type: "project", id: project }, true),
      call("tool-scopes:view", { type: "global", id: "arkelab" }, true),
      call("routine:list", { projectId: project }, true),
    ]).then(([catalog, projectBrief, toolView, globalView, routines]) => {
      if (!live) return;
      setCompany(catalog);
      setBrief(projectBrief);
      setCatalogTools(toolView?.tools || []);
      setGlobalTools(globalView?.tools || []);
      setWorkflows([...(routines?.templates || []), ...(routines?.routines || []).map((item) => ({ id: item.id, name: item.revisions?.at(-1)?.name || item.id }))]);
    });
    return () => { live = false; };
  }, [project]);

  const reload = async () => {
    const ticket = generation.current;
    if (project) {
      const result = await call("ai-tools:list", { projectId: project, provider });
      if (ticket === generation.current) setData(result);
    }
  };
  useEffect(() => {
    let active = true;
    generation.current++;
    setPlans([]);
    setData(null);
    setNotice("");
    if (project) call("ai-tools:list", { projectId: project, provider }).then((result) => { if (active) setData(result); });
    return () => { active = false; generation.current++; };
  }, [project, provider]);

  const reset = () => { setName(""); setDescription(""); setContent(""); setCommand(""); setUrl(""); setArgs(""); setMatcher(""); setPlans([]); };
  const go = (id, nextKind) => { generation.current++; setTab(id); if (nextKind) setKind(nextKind); reset(); setNotice(""); };

  // One plan per selected agent; the same tool is written into each agent's own project files.
  const prepare = async (values, agents) => {
    const ticket = ++generation.current;
    setBusy(true);
    setPlans([]);
    setNotice("");
    try {
      const made = [];
      for (const agent of agents) {
        const agentEvent = values.event ? (agent === "gemini" ? GEMINI_EVENT[values.event] || values.event : values.event) : undefined;
        const result = await call("ai-tools:plan", { projectId: project, ...values, provider: agent, ...(agentEvent ? { event: agentEvent } : {}) });
        if (result) made.push({ agent, plan: result });
      }
      if (ticket === generation.current) setPlans(made);
    } finally {
      setBusy(false);
    }
  };
  const selected = AGENTS.map(([id]) => id).filter((id) => targets[id]);
  const submit = async (e) => {
    e.preventDefault();
    if (!selected.length) { setNotice("Choose at least one agent."); return; }
    if (kind === "skill") {
      const header = `---\nname: ${name}\ndescription: ${description.replace(/\s+/g, " ").trim()}\n---\n\n`;
      await prepare({ kind: "skill", name, content: header + content.trim() + "\n" }, selected);
    } else if (kind === "hook") await prepare({ kind: "hook", event, matcher, command }, selected);
    else await prepare({ kind: "mcp", name, transport, url, command, args: args.split(/\r?\n/).filter(Boolean) }, selected);
  };
  const apply = async () => {
    setBusy(true);
    const done = [], failed = [];
    try {
      for (const { agent, plan } of plans) {
        const result = await call("ai-tools:apply", { id: plan.id, hash: plan.hash });
        (result ? done : failed).push(agent);
      }
      setNotice(`Applied: ${done.join(", ") || "none"}${failed.length ? `. Not applied: ${failed.join(", ")}` : ""}`);
      setPlans([]);
      await reload();
    } finally {
      setBusy(false);
    }
  };
  const remove = (values) => prepare({ ...values, remove: true }, [provider]);

  return (
    <section className="ai-tools-page">
      <header className="ai-tools-intro"><h2>{msg("m_607fb49cd8359fef")}</h2><p>{msg("m_1a5faf35dc7c23d2")}</p></header>
      <div className="screen-tabs" role="tablist" aria-label={msg("m_607fb49cd8359fef")}>
        {[["guide", "Start"], ["map", "What's active in this project"], ["catalog", "On/off and scope"], ["add", "Add"], ["installed", "Attached"]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => go(id)}>{label}</button>
        ))}
      </div>
      {!project ? (
        <p>{msg("m_161ba22dbf9fc9b9")}</p>
      ) : (
        <>
          {TAB_PURPOSE[tab] && <p className="ai-tools-purpose">{TAB_PURPOSE[tab]}</p>}
          {tab === "guide" && <Guide data={data} provider={provider} catalogTools={catalogTools} globalTools={globalTools} onAdd={(id) => go("add", id)} />}
          {tab === "map" && <CompanyResourceMap company={company} brief={brief} tools={catalogTools} globalTools={globalTools} globalNotes={globalNotes} workflows={workflows} projectName={projectName} onOpenCompany={onOpenCompany} />}
          {tab === "catalog" && <ToolScopes project={project} call={call} />}

          {tab === "add" && (
            <form className="stack-form ai-tools-add" onSubmit={submit}>
              <fieldset className="ai-tools-kindpick">
                <legend>{msg("m_5bfb9eeded630519")}</legend>
                {KINDS.map((item) => (
                  <label key={item.id} className={kind === item.id ? "is-selected" : ""}>
                    <input type="radio" name="kind" checked={kind === item.id} onChange={() => { setKind(item.id); setPlans([]); }} />
                    <span><strong>{item.title}</strong><small>{item.what}</small></span>
                  </label>
                ))}
              </fieldset>

              <fieldset>
                <legend>{msg("m_710771920cd9ba8e")}</legend>
                {kind === "skill" && <>
                  <label>{msg("m_1d97c9fec35ad3ba")}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={msg("m_9a0001914861fcd1")} required pattern="[a-z][a-z0-9-]{1,59}" title={msg("m_295f345a3050ce8e")} /></label>
                  <label>{msg("m_bf46aac08297ec08")}<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={msg("m_c655cb4095813d63")} required /></label>
                  <label>{msg("m_a419d961fdcbe286")}<textarea rows={10} value={content} onChange={(e) => setContent(e.target.value)} placeholder={msg("m_51865fe43e0097ad")} required /></label>
                  <p className="ai-tools-hint">{msg("m_7831e52bf95c430d")}</p>
                </>}
                {kind === "hook" && <>
                  <label>{msg("m_1cb22b6a53fd611b")}<select value={event} onChange={(e) => setEvent(e.target.value)}>{HOOK_EVENTS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
                  {(event === "PreToolUse" || event === "PostToolUse") && <label>{msg("m_b770138b861f379b")}<input value={matcher} onChange={(e) => setMatcher(e.target.value)} placeholder={msg("m_d1e9567da9a8a4b0")} /></label>}
                  <label>{msg("m_4e43c7d427356d0e")}<input value={command} onChange={(e) => setCommand(e.target.value)} placeholder={msg("m_110494212c9ea068")} required /></label>
                  <p className="ai-tools-hint">{msg("m_bcec1b46556d2d22")}</p>
                </>}
                {kind === "mcp" && <>
                  <div className="ai-tools-presets"><small>{msg("m_30a2fb54ddd65f8b")}</small>{MCP_PRESETS.map((item) => <button type="button" key={item.name} onClick={() => { setName(item.name); setTransport(item.transport); setCommand(item.command); setArgs(item.args); setUrl(""); }}>{item.label}</button>)}</div>
                  <label>{msg("m_1d97c9fec35ad3ba")}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={msg("m_7827e8eb2cb3b95f")} required pattern="[a-z][a-z0-9_-]{1,59}" title={msg("m_c6f5a803833ee108")} /></label>
                  <label>{msg("m_0f00dafb67cb9396")}<select value={transport} onChange={(e) => setTransport(e.target.value)}><option value="http">{msg("m_bfe41c92bb0101ee")}</option><option value="stdio">{msg("m_ca84b2c8abd3785d")}</option></select></label>
                  {transport === "http" ? <label>{msg("m_32c6bebf1cb00776")}<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={msg("m_448ed02ac312364d")} required /></label> : <>
                    <label>{msg("m_7a0b514ce14e2867")}<input value={command} onChange={(e) => setCommand(e.target.value)} placeholder={msg("m_7c2a28952d526238")} required /></label>
                    <label>{msg("m_3e80668a47171f3e")}<textarea rows={3} value={args} onChange={(e) => setArgs(e.target.value)} /></label>
                  </>}
                  <p className="ai-tools-hint">{msg("m_648c42fc0a408f71")}</p>
                </>}
              </fieldset>

              <fieldset>
                <legend>{msg("m_50cab032ccdef49b")}</legend>
                <div className="ai-tools-targets">{AGENTS.map(([id, label]) => <label key={id}><input type="checkbox" checked={targets[id]} onChange={() => setTargets((old) => ({ ...old, [id]: !old[id] }))} />{label}</label>)}</div>
                <p className="ai-tools-hint">{msg("m_3867ab4b628a42a4")}</p>
              </fieldset>
              <button className="primary" disabled={busy}>{msg("m_eb0101c871c424b4")}</button>
            </form>
          )}

          {tab === "installed" && (
            <section>
              <label className="provider-selector">{msg("m_4418a04245ae836c")}<select disabled={busy} value={provider} onChange={(e) => setProvider(e.target.value)}>{AGENTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
              </label>
              {provider === "claude" && <AgentPolicyStats project={project} call={call} />}
              <h3>{msg("m_828599343e4c4d14")}</h3>
              <button disabled={busy} onClick={async () => { const ticket = ++generation.current; const result = await call("ai-tools:import", { projectId: project, provider }); if (result && ticket === generation.current) setPlans([{ agent: provider, plan: result }]); }}>{msg("m_4bc8a0a33766dc17")}</button>
              {!data?.skills.length && <p className="quiet-empty">{msg("m_c73aead61d7a76fc")}</p>}
              {data?.skills.map((skill) => <div className="domain-row" key={skill.name}><div><strong>{skill.name}</strong><small>{skill.path}</small></div><button onClick={() => remove({ kind: "skill", name: skill.name })}>{msg("m_b88019aa289e7800")}</button></div>)}
              <h3>{msg("m_c68c1a129aae1255")}</h3>
              {!data?.hooks.length && <p className="quiet-empty">{msg("m_0b31bf0ee379cf7e")}</p>}
              {data?.hooks.map((hook) => <div className="domain-row" key={hook.event + hook.index}><div><strong>{hook.event}{hook.matcher ? " · " + hook.matcher : ""}</strong><code>{hook.commands.join("; ")}</code><small>{hook.path}</small></div><button onClick={() => remove({ kind: "hook", event: hook.event, index: hook.index })}>{msg("m_b88019aa289e7800")}</button></div>)}
              <h3>{msg("m_28417acd847fec17")}</h3>
              {!data?.servers.length && <p className="quiet-empty">{msg("m_6a1cd032b8678e30")}</p>}
              {data?.servers.map((server) => <div className="domain-row" key={server.name}><div><strong>{server.name} · {server.transport}</strong><code>{server.endpoint}</code><small>{msg("m_d1604e2669fba9b3")}{server.path}</small></div><button onClick={() => remove({ kind: "mcp", name: server.name })}>{msg("m_b88019aa289e7800")}</button></div>)}
              <div className="actions">
                <button onClick={reload}>{msg("m_63cd725787a8e21f")}</button>
                <button onClick={async () => { const result = await call("ai-tools:rollback"); if (result) setPlans([{ agent: provider, plan: result }]); }}>{msg("m_54d9f18e45a70f7c")}</button>
              </div>
            </section>
          )}

          {plans.length > 0 && (
            <section className="config-plan">
              <h2>{msg("m_108a8706cf3023a2")}{plans[0].plan.label}</h2>
              <p>{msg("m_269d5f665b4d3f3f")}</p>
              {plans.map(({ agent, plan }) => (
                <div key={plan.id}>
                  <h3>{AGENTS.find(([id]) => id === agent)?.[1] || agent}</h3>
                  <p>{msg("m_b37af55c5d2f6a00")}<code>{plan.root}</code></p>
                  {plan.files.map((file) => (
                    <details key={file.path}>
                      <summary>{file.path}{file.after === null ? msg("m_1d5d466ca3113397") : ""}</summary>
                      <div className="compare">
                        <section><h3>{msg("m_c9809cb125806a99")}</h3><pre>{file.before ?? msg("m_f15501e4caf61d22")}</pre></section>
                        <section><h3>{msg("m_765eb2f15309fe7b")}</h3><pre>{file.after ?? msg("m_b15b891f0dca6c54")}</pre></section>
                      </div>
                    </details>
                  ))}
                </div>
              ))}
              <button className="primary" disabled={busy} onClick={apply}>{msg("m_08a24723d591db14")}</button>
              <button onClick={() => setPlans([])}>{msg("m_39a8d28c1c6b8f0c")}</button>
            </section>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
