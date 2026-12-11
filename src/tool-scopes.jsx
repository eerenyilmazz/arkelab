import { msg } from './i18n.mjs';
import React, { useEffect, useMemo, useRef, useState } from "react";
import "./tool-scopes.css";
const levelNames = {
  project: "Project",
  global: "ArkeLab-wide",
};
const choices = [
  ["inherit", "Inherit"],
  ["on", "On"],
  ["off", "Closed"],
];
const stateLabel = { on: "On", off: "Closed" };
const typeInfo = {
  skill: { label: "Skill", text: "Teaches the agent how to work on a specific job." },
  doc: { label: "Document", text: "Information or a rule the agent reads when needed." },
  mcp: { label: "MCP", text: "Connects a new tool or service to the agent. Runs commands." },
  hook: { label: "Hook", text: "Runs a command automatically on an event. Claude only." },
};
const agentNames = { claude: "Claude", codex: "Codex", gemini: "Gemini" };
const supportText = { auto: "automatic", manual: "manual install", rule: "rule text only", none: "not supported" };
const hookEvents = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "SessionStart", "Stop"];
const emptyForm = { id: "", name: "", type: "skill", summary: "", trigger: "", mode: "on-demand", pros: "", cons: "", content: "", runs: "", event: "PreToolUse", matcher: "", command: "", args: "", source: "manual", repo: "", ref: "main", path: "" };
const slug = (text) => text.toLocaleLowerCase("tr").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
const filters = [
  ["all", "All"],
  ["on", "On"],
  ["off", "Closed"],
];
function typeOf(tool) {
  if (tool.pluginType) return typeInfo[tool.pluginType].label;
  return tool.kind === "skill" ? "Skill" : tool.kind === "feature" ? "Feature" : "Extension";
}
export function ToolScopes({ project, call }) {
  const [view, setView] = useState(null),
    [target, setTarget] = useState({ type: "project", id: project }),
    [targets, setTargets] = useState(null),
    [level, setLevel] = useState("project"),
    [plan, setPlan] = useState(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [form, setForm] = useState(emptyForm),
    [adding, setAdding] = useState(false),
    [idTouched, setIdTouched] = useState(false),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all");
  const generation = useRef(0);
  const reload = async (next = target) => {
    const ticket = generation.current;
    const result = await call("tool-scopes:view", { type: next.type, id: next.id });
    if (result && ticket === generation.current) setView(result);
  };
  useEffect(() => {
    generation.current++;
    setView(null);
    setPlan(null);
    setNotice("");
    const first = { type: "project", id: project };
    setTarget(first);
    setLevel("project");
    if (project) {
      reload(first);
      call("tool-scopes:targets", {}).then((result) => result && setTargets(result));
    }
    return () => {
      generation.current++;
    };
  }, [project]);
  const shown = useMemo(() => {
    if (!view) return [];
    const text = query.trim().toLocaleLowerCase("tr");
    return view.tools.filter((tool) => (filter === "all" || tool.state === filter) && (!text || (tool.title + " " + tool.summary + " " + (tool.author || "")).toLocaleLowerCase("tr").includes(text)));
  }, [view, query, filter]);
  if (!project) return null;
  if (!view) return <p className="quiet-empty">{msg("m_83fb071843bc5cbf")}</p>;
  const pick = (value) => {
    const [type, ...rest] = value.split(":"),
      next = { type, id: rest.join(":") };
    generation.current++;
    setTarget(next);
    setLevel(type);
    setView(null);
    setPlan(null);
    setNotice("");
    reload(next);
  };
  const scope = view.chain.find((item) => item.type === level) || view.chain[0],
    shared = level !== "project",
    planProject = target.type === "project" ? target.id : null,
    onCount = view.tools.filter((tool) => tool.state === "on").length,
    chosen = ["claude", "codex", "gemini"];
  const run = async (work) => {
    setBusy(true);
    setNotice("");
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };
  const choose = (tool, state) =>
    run(async () => {
      setPlan(null);
      await call("tool-scopes:set", { type: scope.type, id: scope.id, toolId: tool.id, state });
      await reload();
    });
  const prepare = () =>
    run(async () => {
      const ticket = ++generation.current;
      const result = await call("tool-scopes:plan", { projectId: planProject, providers: chosen });
      if (!result || ticket !== generation.current) return;
      if (result.upToDate) {
        setPlan(null);
        setNotice("The project files are already current; nothing to write.");
      } else setPlan(result);
    });
  const apply = () =>
    run(async () => {
      const result = await call("files:apply", { id: plan.id, hash: plan.hash, resolutions: {} });
      if (result) {
        setPlan(null);
        setNotice("Applied: the choices were written to the project files. They take effect when you open a new agent session.");
        await reload();
      }
    });
  const field = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const setName = (e) => setForm({ ...form, name: e.target.value, ...(idTouched ? {} : { id: slug(e.target.value) }) });
  const openForm = () => {
    setForm(emptyForm);
    setIdTouched(false);
    setAdding(true);
  };
  const addTool = (event) => {
    event.preventDefault();
    const runnable = form.type === "hook" || form.type === "mcp",
      linked = form.source === "link" && !runnable,
      manifest = {
        id: form.id.trim(),
        name: form.name.trim(),
        type: form.type,
        summary: form.summary.trim(),
        trigger: form.trigger.trim(),
        mode: runnable ? "on-demand" : form.mode,
        pros: form.pros.trim(),
        cons: form.cons.trim(),
        file: { skill: "SKILL.md", doc: "DOC.md" }[form.type] || "README.md",
      };
    if (linked) manifest.link = { repo: form.repo.trim(), ref: form.ref.trim() || "main", path: form.path.trim() };
    if (form.type === "hook") {
      manifest.runs = form.runs.trim();
      manifest.hook = { event: form.event, command: form.command.trim(), ...(form.matcher.trim() ? { matcher: form.matcher.trim() } : {}) };
    }
    if (form.type === "mcp") {
      manifest.runs = form.runs.trim();
      manifest.mcp = { command: form.command.trim(), args: form.args.split("\n").map((x) => x.trim()).filter(Boolean) };
    }
    return run(async () => {
      const result = await call("tool-scopes:add", { manifest, content: linked ? "" : form.content.trim() || form.summary.trim(), type: target.type, id: target.id });
      if (result) {
        setView(result);
        setAdding(false);
        setNotice("The tool was added and starts off. To use it, find it in the list and turn it On.");
        setQuery(manifest.name);
      }
    });
  };
  const shareTool = (tool) =>
    run(async () => {
      const result = await call("tool-scopes:share", { toolId: tool.id });
      if (result) {
        setPlan(result);
        setNotice("A plan that writes the files to the ArkeLab source project so it reaches everyone is ready. Apply it, then send it with the normal publish flow.");
      }
    });
  const removeTool = (tool) =>
    run(async () => {
      const result = await call("tool-scopes:remove", { toolId: tool.id, type: target.type, id: target.id });
      if (result) setView(result);
    });
  const runnable = form.type === "hook" || form.type === "mcp";
  return (
    <section className="tool-scopes">
      <header className="ts-head">
        <h2>{msg("m_4a427b8a07fe6650")}</h2>
        <p>{msg("m_60d2a48c805bbb6c")}</p>
        <ol className="ts-steps" aria-label={msg("m_7293b181ae7d6059")}>
          <li><b>1</b>{msg("m_9bde733e1781bbf1")}</li>
          <li><b>2</b>{msg("m_ebce5f195b88dab1")}</li>
          <li><b>3</b>{msg("m_23661b363d8f7ab8")}</li>
        </ol>
      </header>

      <section className="ts-panel" aria-labelledby="ts-scope">
        <h3 id="ts-scope"><b>1</b>{msg("m_45fae9b5157bde69")}</h3>
        {targets && (
          <label className="scope-target">{msg("m_c416f7e1574020ec")}<select value={target.type + ":" + target.id} onChange={(e) => pick(e.target.value)} disabled={busy}>
              <option value={"global:" + targets.global.id}>{targets.global.name}</option>
              <optgroup label="Projects">
                {targets.projects.map((x) => <option key={x.id} value={"project:" + x.id}>{/^.+-arke-\d+$/i.test(x.name) ? msg("m_3eefd94de7a29f67", { value0: (x.name) }) : x.name}</option>)}
              </optgroup>
            </select>
          </label>
        )}
        <div className="screen-tabs" role="tablist" aria-label={msg("m_1fff4f0052a8082b")}>
          {view.chain.filter(item => item.type === 'global' || item.type === 'project').map((item) => (
            <button key={item.type} role="tab" aria-selected={level === item.type} onClick={() => setLevel(item.type)}>
              {levelNames[item.type]}
              <small>{item.name}</small>
            </button>
          ))}
        </div>
        <p className={"scope-sharing " + (shared ? "shared" : "personal")} role="note">
          {shared
            ? <><b>{levelNames[level]}: {scope.name}</b>{msg("m_02ea9da288ee62d5")}</>
            : <><b>{msg("m_4e01ba19ebd0f4e0")}{scope.name}</b>{msg("m_dd5b56bda162883d")}</>}
        </p>
        {target.type === 'project' && /^.+-arke-\d+$/i.test(scope.name) && <p className="scope-sharing personal" role="note"><b>{scope.name}</b>{msg("m_e3799e49402d5ad8")}</p>}
      </section>

      <section className="ts-panel" aria-labelledby="ts-tools">
        <div className="ts-toolbar">
          <h3 id="ts-tools"><b>2</b>{msg("m_fde12507e186e76d")}<small>{onCount}{msg("m_1858f8d0f429b0f4")}{view.tools.length}{msg("m_4ceefa416c42f5cd")}</small></h3>
          <button className="primary" onClick={() => (adding ? setAdding(false) : openForm())} aria-expanded={adding}>{adding ? msg("m_39a8d28c1c6b8f0c") : msg("m_8d0a45065668a70b")}</button>
        </div>

        {adding && (
          <form className="tool-add" onSubmit={addTool}>
            <fieldset>
              <legend>{msg("m_0be731d317742b37")}</legend>
              <div className="type-cards" role="radiogroup">
                {Object.entries(typeInfo).map(([type, info]) => (
                  <label key={type} className={"type-card" + (form.type === type ? " selected" : "")}>
                    <input type="radio" name="tool-type" checked={form.type === type} onChange={() => setForm({ ...form, type, source: type === "skill" || type === "doc" ? form.source : "manual" })} />
                    <b>{info.label}</b>
                    <small>{info.text}</small>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="form-row">
              <label>{msg("m_1d97c9fec35ad3ba")}<input required value={form.name} onChange={setName} placeholder={msg("m_40fd73135c3de5a6")} /></label>
              <label>{msg("m_7477dcfd2ff4b501")}<input required pattern="[a-z][a-z0-9-]{1,29}" value={form.id} onChange={(e) => { setIdTouched(true); setForm({ ...form, id: e.target.value }); }} /><small>{msg("m_263d0a5f2c6433d4")}</small></label>
            </div>
            <label>{msg("m_f2bb26c1ac5a11af")}<input required minLength={10} maxLength={200} {...field("summary")} placeholder={msg("m_d34517ca30a3b5bc")} /></label>
            {!runnable && (
              <fieldset>
                <legend>{msg("m_5d763a7c24734bef")}</legend>
                <label className="radio"><input type="radio" name="tool-mode" checked={form.mode === "on-demand"} onChange={() => setForm({ ...form, mode: "on-demand" })} />{msg("m_7910810ae33e0b4c")}</label>
                <label className="radio"><input type="radio" name="tool-mode" checked={form.mode === "always"} onChange={() => setForm({ ...form, mode: "always" })} />{msg("m_1ab7b09c0b206768")}</label>
              </fieldset>
            )}
            <label>{form.mode === "always" && !runnable ? msg("m_a431fdc3b9e9c48b") : msg("m_aae53e7a57d8fcb8")}
              <input required minLength={10} maxLength={200} {...field("trigger")} placeholder={form.mode === "always" && !runnable ? msg("m_23c6d181922ddf36") : msg("m_cf101f5c679ed9bc")} />
              {!(form.mode === "always" && !runnable) && <small>{msg("m_9189567abf747653")}</small>}
            </label>
            <div className="form-row">
              <label>{msg("m_e64ff3349fbecb60")}<textarea required minLength={20} maxLength={400} rows={2} {...field("pros")} placeholder={msg("m_54b6189ebe864703")} /></label>
              <label>{msg("m_58fa8ecab197057c")}<textarea required minLength={20} maxLength={400} rows={2} {...field("cons")} placeholder={msg("m_54b6189ebe864703")} /></label>
            </div>
            {runnable && (
              <fieldset>
                <legend>{msg("m_868113b3f1450f98")}</legend>
                <label>{msg("m_be92661de6adeed0")}<input required minLength={20} maxLength={400} {...field("runs")} /></label>
                {form.type === "hook" && (
                  <div className="form-row">
                    <label>{msg("m_623ed3e8ac0bedc5")}<select {...field("event")}>{hookEvents.map((e) => <option key={e}>{e}</option>)}</select></label>
                    <label>{msg("m_89c0aeea7568bcf1")}<input {...field("matcher")} placeholder={msg("m_d1e9567da9a8a4b0")} /></label>
                  </div>
                )}
                <label>{msg("m_7a0b514ce14e2867")}<input required maxLength={300} {...field("command")} placeholder={form.type === "mcp" ? msg("m_7c2a28952d526238") : msg("m_c5e26e8aa710efcb")} /></label>
                {form.type === "mcp" && <label>{msg("m_4d298f2fefa44903")}<textarea rows={3} {...field("args")} placeholder={msg("m_ee6e1ca99893bce4")} /><small>{msg("m_e98c1de0dd375b71")}</small></label>}
                <small className="warn">{msg("m_c4b0194681153c3d")}</small>
              </fieldset>
            )}
            {!runnable && (
              <fieldset>
                <legend>{msg("m_d4a05e111b210fcf")}</legend>
                <label className="radio"><input type="radio" name="tool-source" checked={form.source === "manual"} onChange={() => setForm({ ...form, source: "manual" })} />{msg("m_fb3539b913bc17a3")}</label>
                <label className="radio"><input type="radio" name="tool-source" checked={form.source === "link"} onChange={() => setForm({ ...form, source: "link" })} />{msg("m_13860f7d6ad1a6f4")}</label>
                {form.source === "link" ? (
                  <>
                    <div className="form-row">
                      <label>{msg("m_582095fbe4c349d0")}<input required placeholder={msg("m_21fcbee2e5fa5e51")} {...field("repo")} /></label>
                      <label>{msg("m_a3ac0073cd147c1b")}<input required {...field("ref")} /></label>
                    </div>
                    <label>{msg("m_da48cbcd49b3de0b")}<input required placeholder={msg("m_fa8b0c2ef9a46c2d")} {...field("path")} /><small>{msg("m_96c3e3716d456bd3")}</small></label>
                    <small>{msg("m_9641ba74fb3511ed")}</small>
                  </>
                ) : (
                  <label>{msg("m_674b96f88f1c3f9f")}<textarea rows={6} required {...field("content")} /></label>
                )}
              </fieldset>
            )}
            <div className="form-actions">
              <button className="primary" disabled={busy}>{msg("m_80c264c709561afd")}</button>
              <button type="button" onClick={() => setAdding(false)}>{msg("m_39a8d28c1c6b8f0c")}</button>
            </div>
          </form>
        )}

        <div className="ts-filter">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={msg("m_f8f993b6fd834dda")} aria-label={msg("m_fbfbbb5c80685415")} />
          <div className="chips" role="group" aria-label={msg("m_7dfdca47da4a58bb")}>
            {filters.map(([value, label]) => (
              <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
            ))}
          </div>
        </div>

        {view.authors?.length > 0 && (
          <details className="author-toggles">
            <summary>{msg("m_9434e6f372b64d73")}</summary>
            {view.authors.map((item) => (
              <div key={item.author} className="author-row">
                <span>{item.author} · {item.count}{msg("m_86225fce2c2f98f2")}{stateLabel[item.state]}</span>
                <div className="tool-choice" role="group" aria-label={item.author + msg("m_a07f92ac8e3a745b")}>
                  {choices.map(([value, label]) => (
                    <button key={value} aria-pressed={(item.levels?.[level] || "inherit") === value} disabled={busy} onClick={() => choose({ id: "a-" + item.author }, value)}>{label}</button>
                  ))}
                </div>
              </div>
            ))}
          </details>
        )}
        {view.invalid?.length > 0 && (
          <p role="note" className="scope-sharing personal">{view.invalid.length}{msg("m_f8878635f9db519e")}{view.invalid.map((item) => item.path).join(", ")}</p>
        )}

        {shown.length === 0 && <p className="quiet-empty">{view.tools.length ? msg("m_bb89ff9b8d4f6bf6") : msg("m_381ff39129d7153f")}</p>}
        {shown.map((tool) => {
          const own = tool.levels.find((item) => item.type === level)?.value || "inherit";
          return (
            <article className="tool-card" key={tool.id}>
              <div className="tool-card-main">
                <div className="tool-title">
                  <strong>{tool.title}</strong>
                  <span className={"tool-state " + tool.state}>{stateLabel[tool.state]}</span>
                  <span className="badge">{typeOf(tool)}</span>
                  {tool.mode === "always" && <span className="badge">{msg("m_c4efabbe51c2008c")}</span>}
                  {tool.author && <span className="badge">{tool.author}</span>}
                  {tool.home && <span className="badge">{levelNames[tool.home.type]}: {tool.home.name}</span>}
                  {tool.pending && <span className="badge warn">{msg("m_83b3976ea0557a51")}</span>}
                </div>
                <p>{tool.summary}</p>
                <small className="tool-why">
                  {tool.from
                    ? <>{msg("m_a17d9ce78f717340", { value0: (levelNames[tool.from.type]), value1: (tool.from.name) })}{msg("m_96af5bd470776de2")}{stateLabel[tool.state].toLocaleLowerCase('tr')}.</>
                    : <>{msg("m_d6a8055a044de1c2")}{stateLabel[tool.state].toLocaleLowerCase("tr")}.</>}
                  {tool.elsewhere?.length > 0 && <>{msg("m_32c70382e2a7f66c")}{tool.elsewhere.map((x) => x.name).join(", ")}.</>}
                </small>
                <details className="tool-more">
                  <summary>{msg("m_70aab7b9b7e313d2")}</summary>
                  <dl>
                    <dt>{msg("m_521c513aa57be044")}</dt><dd>{tool.whenToUse}</dd>
                    {tool.pros && <><dt>{msg("m_e64ff3349fbecb60")}</dt><dd>{tool.pros}</dd></>}
                    {tool.cons && <><dt>{msg("m_58fa8ecab197057c")}</dt><dd>{tool.cons}</dd></>}
                    {tool.saves && <><dt>{msg("m_53d089e7a4b520e6")}</dt><dd>{tool.saves}</dd></>}
                    <dt>{msg("m_dce27252948bb815")}</dt><dd>{tool.mode === "always" ? msg("m_2a496a0db6a40832") : msg("m_06512e4ac631df98")}</dd>
                    {tool.support && <><dt>{msg("m_28c54360e66022be")}</dt><dd>{Object.keys(agentNames).map((agent) => agentNames[agent] + ": " + supportText[tool.support[agent]]).join(" · ")}</dd></>}
                    {tool.runs && <><dt>{msg("m_d5795b8fc5674d29")}</dt><dd>{tool.runs} <code>{tool.hook ? tool.hook.command : tool.mcp.command + " " + tool.mcp.args.join(" ")}</code></dd></>}
                    {tool.link && <><dt>{msg("m_7916c8f0474be4f0")}</dt><dd><code>{tool.link.repo}@{tool.link.ref.slice(0, 7)}</code> {tool.link.path}{tool.link.digest ? msg("m_6ed515246025c39c") : ""}</dd></>}
                    {tool.requires && <><dt>{msg("m_0d6097c5e1b80301")}</dt><dd>{tool.requires}</dd></>}
                    {tool.manual?.codex && <><dt>{msg("m_44cd7c5eb6d889c4")}</dt><dd><code>{tool.manual.codex}</code></dd></>}
                  </dl>
                  {tool.origin === "personal" && (
                    <div className="tool-actions">
                      <button disabled={busy} onClick={() => shareTool(tool)}>{msg("m_13ac0c31dc6d28f2")}</button>
                      <button className="tool-remove" disabled={busy} onClick={() => removeTool(tool)}>{msg("m_f698e9b40f9f0d1c")}</button>
                    </div>
                  )}
                </details>
              </div>
              <div className="tool-choice" role="group" aria-label={tool.title + msg("m_14c0bd26f2981e98")}>
                {choices.map(([value, label]) => (
                  <button key={value} aria-pressed={own === value} disabled={busy} onClick={() => choose(tool, value)} title={value === "inherit" ? msg("m_ee23cb8992813e0d") : ""}>{label}</button>
                ))}
              </div>
            </article>
          );
        })}
      </section>

      <section className="ts-panel tool-apply" aria-labelledby="ts-apply">
        <h3 id="ts-apply"><b>3</b>{msg("m_23661b363d8f7ab8")}</h3>
        <p>{msg("m_191104b8e874b919")}</p>
        <button className="primary" disabled={busy || !planProject} title={planProject ? "" : msg("m_9c68c571fddb8ad5")} onClick={prepare}>{msg("m_1fd6e5948088c40f")}</button>
        {!planProject && <small className="warn">{msg("m_32a6e856801ed46b")}<b>{msg("m_d5d6b34ec24d82e6")}</b>{msg("m_80a7803964d9f474")}{levelNames[target.type]}{msg("m_fb169676824fdbef")}</small>}
      </section>

      {plan && (
        <section className="config-plan">
          <h3>{msg("m_efb2be89fef6a7e8")}</h3>
          {plan.files.map((file) => (
            <details key={file.path} open>
              <summary>{file.path}</summary>
              <div className="compare">
                <section>
                  <h4>{msg("m_c9809cb125806a99")}</h4>
                  <pre>{file.before ?? msg("m_c4f18b9a6d3a7c2a")}</pre>
                </section>
                <section>
                  <h4>{msg("m_765eb2f15309fe7b")}</h4>
                  <pre>{file.after}</pre>
                </section>
              </div>
            </details>
          ))}
          <div className="form-actions">
            <button className="primary" disabled={busy} onClick={apply}>{msg("m_2bc4ce27578a1533")}</button>
            <button onClick={() => setPlan(null)}>{msg("m_39a8d28c1c6b8f0c")}</button>
          </div>
        </section>
      )}
      <p role="status" aria-live="polite" className="ts-notice">{notice}</p>
    </section>
  );
}
