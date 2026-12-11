import { TerminalPane } from "./terminal/terminal-pane.jsx";
import { TerminalWorkspace } from './terminal/workspace/TerminalWorkspace.jsx';
import { CachedTerminalPane, registerTerminalPane, TerminalCacheRetention } from './terminal/workspace/mountTerminalPane.jsx';
import { MAX_TERMINALS } from './terminal/workspace/layoutPersistence.js';
import { visibleSessions } from './terminal/workspace/tabModel.js';
import {Nexus} from './nexus.jsx';
import {RoutinesPage} from './routines.jsx';
import { msg, locale } from './i18n.mjs';
import { IdePage } from './ide-page.jsx';
import {GitWorkspace} from './git-workspace.jsx';
import {ScopeNotes} from './scope-notes.jsx';
import {SetupWizard} from './setup-wizard.jsx';
import {CompanyPage} from './company-page.jsx';
import {ReusePage} from './reuse-page.jsx';
import {DailyFiles} from './daily-files.jsx';
import {AiToolsPage} from './ai-tools-page.jsx';
import {ScreenGuide} from './screen-guide.jsx';
import {TerminalAssistant} from './terminal-assistant.jsx';
import {AccountsPage} from './accounts-page.jsx';
import {TerminalJobs} from './terminal-jobs.jsx';
import React, { useState, useEffect, useLayoutEffect } from "react";
import { ModelEndpointsPage } from "./model-endpoints.jsx";
import { OverviewDashboard } from "./overview-dashboard.jsx";
import { AiAccounts } from "./ai-accounts.jsx";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  TerminalSquare,
  FolderGit2,
  Columns3,
  Boxes,
  Settings2,
  Plus,
  ArrowUpRight,
  ChevronRight,
  Search,
  Command,
  GitBranch,
  Activity,
  PanelLeftOpen,
  PanelRightClose,
  Check,
  Play,
  Square,
  X,
  RefreshCw,
  ArrowDownToLine,
  Layers,
  ShieldCheck,
  FileText,
  ListChecks,
  Code2,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./styles.css";
import { displayProjectName } from "./project-list.jsx";
import { Sidebar } from "./shell/Sidebar.jsx";
import { useShellLayout } from "./shell/useResponsive.js";
import { Mark } from "./shell/Mark.jsx";
import { version } from "../package.json";
import { ApprovalInbox } from "./agents-page.jsx";
import { FilePackages } from "./file-packages.jsx";
import { StoragePage } from "./storage-page.jsx";
import {
  KnowledgePage,
  ToolsPage,
  GitFiles,
  UsagePage,
  PackageOperations,
} from "./pages.jsx";
import { IntegrationsPage } from "./integrations-page.jsx";
import { TaskBoardPanel } from "./task-board-panel.jsx";
const empty = {
  projects: [],
  tasks: [],
  sessions: [],
};
// The sidebar shows a few groups; a group with several screens opens them as tabs at the top of the page.
const nav = [
  ["overview", msg("m_d4b1ea5708dd5329"), LayoutDashboard, ["overview"]],
  ["terminal", msg("m_7482c40f80396cac"), TerminalSquare, ["terminal"]],
  ["board", msg("m_b3a60e61a5233d05"), Columns3, ["board"]],
  ["git", msg("m_b949c922b6ef9ffb"), FolderGit2, ["git"]],
  ["code", msg("m_340f463033e0fd5d"), Code2, ["tools", "ide"]],
  ["automation", msg("m_c31229cf26ef6a8b"), ListChecks, ["routines", "templates"]],
  ["ai", msg("m_11fb682be0a0233d"), Settings2, ["ai-tools", "models", "organization"]],
];
const settingsViews = ["settings", "profiles", "integrations", "storage", "knowledge"];
// Roles and templates (company, PM and specialist agents) only appear when team roles are turned on in Settings.
const groupViews = (views, teamRoles) => teamRoles ? views : views.filter((view) => view !== "organization");
const viewGroup = (view, teamRoles) => settingsViews.includes(view) ? settingsViews : groupViews(nav.find((group) => group[3].includes(view))?.[3] || [], teamRoles);
// Every screen, for page titles, tabs and the command palette.
const pages = [
  ["overview", msg("m_a0fc843e280af879"), LayoutDashboard],
  ["terminal", msg("m_5261cc327d6a83e4"), TerminalSquare],
  ["ide", msg("m_2a79f5d9f8b3770a"), Code2],
  ["ai-tools", msg("m_607fb49cd8359fef"), Settings2],
  ["models", msg("m_4265e24b7f7f36d5"), Activity],
  ["board", msg("m_b22a176b2ddfa0a7"), Columns3],
  ["git", msg("m_4c16e078bbf3374f"), FolderGit2],
  ["templates", msg("m_a6ca2c40c793363e"), Boxes],
  ['routines',msg("m_11cb701ad2fd42ff"),ListChecks],
  ["tools", msg("m_2d76ba0c80724ad8"), FileText],
  ["knowledge", msg("m_664e53d46aecf120"), Layers],
  ["organization", msg("m_b0ca3f0d458be543"), Boxes],
  ["profiles", msg("m_0f8e4ae36c4875f0"), ShieldCheck],
  ["storage", msg("m_fc4b0da80b1ceb5c"), Settings2],
  ["integrations", msg("m_fbdde700237f60e3"), ArrowUpRight],
  ["settings", msg("m_4bff183ea826517b").trim(), Settings2],
];
const pageLabel = (view) => pages.find((n) => n[0] === view)?.[1];
const api = window.arke;
function App() {
  const [nexusOpen,setNexusOpen]=useState(false);
  const [state, setState] = useState(empty),
    [view, setRawView] = useState("terminal"),
    [ideOpenRequest, setIdeOpenRequest] = useState(0),
    [project, setProject] = useState(""),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [task, setTask] = useState(""),
    [openTaskRequest, setOpenTaskRequest] = useState(""),
    [template, setTemplate] = useState(""),
    [templateGit, setTemplateGit] = useState(false),
    [templatePurpose, setTemplatePurpose] = useState(''),
    [setup, setSetup] = useState(null),
    [plan, setPlan] = useState(null),
    [packageMode, setPackageMode] = useState("starter"),
    [palette, setPalette] = useState(false),
    [activeSession, setActiveSession] = useState(null),
    [starting, setStarting] = useState(false),
    [inspector, setInspector] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const setView = target => setRawView(['agents','definition','services','development','workflows','scope'].includes(target) ? 'terminal' : target);
  const [quickNotice,setQuickNotice]=useState(''),[layoutOpen,setLayoutOpen]=useState(false);
  useEffect(()=>setQuickNotice(''),[project]);
  const call = async (action, args, background = false) => {
    if (!background) setError("");
    try {
      if (!api)
        throw Error(
          "This operation is available in the desktop app. Open it with npm start.",
        );
      return await api.call(action, args);
    } catch (e) {
      if (!background) setError(e.message.replace(/^Error invoking remote method 'arke': (?:Error: )?/, ""));
      return null;
    }
  };
  const load = async () => {
    const s = await call("state", undefined, true);
    if (s) {
      setState(s);
      if (typeof s.preferences?.inspector === "boolean")
        setInspector(s.preferences.inspector);
      setProject(
        (p) =>
          p ||
          s.projects.find((project) => project.kind === "arkelab-source")?.id ||
          s.projects[0]?.id ||
          "",
      );
    }
  };
  useEffect(() => {
    if (typeof state.preferences?.sidebarCollapsed === "boolean")
      setSidebarCollapsed(state.preferences.sidebarCollapsed);
  }, [state.preferences?.sidebarCollapsed]);
  useEffect(() => {
    if (api) load();
    const off = api?.onTerminal((e) => {
      if (e.exitCode !== undefined || e.connectionLost) load();
    });
    let agentTimer;
    const offAgent = api?.onAgent?.(() => {
      if (!agentTimer)
        agentTimer = setTimeout(() => {
          agentTimer = null;
          load();
        }, 200);
    });
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        if (e.target instanceof Element && e.target.closest(".xterm")) return;
        e.preventDefault();
        setPalette((p) => !p);
      }
      if (e.key === "Escape") setPalette(false);
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
      off?.();
      offAgent?.();
      clearTimeout(agentTimer);
    };
  }, []);
  const current = state.projects.find((p) => p.id === project),
    sessions = state.sessions.filter((s) => s.status === "running");
  useEffect(() => {
    setActiveSession(null);
  }, [project, state.profile?.id]);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [view, project, state.profile?.id, nexusOpen]);
  const layout = state.preferences?.layouts?.default || {};
  const showInspector = layout.inspector ?? inspector;
  const terminalCapacity = sessions.length >= MAX_TERMINALS;
  const update = async (action, args) => {
    const s = await call(action, args);
    if (s) {
      setState(s);
      if (!project) setProject(s.projects[0]?.id || "");
    }
    return s;
  };
  const removeProject = async (item) => {
    if (!window.confirm(`${item.name} remove from ArkeLab? The folder and tasks are kept.`)) return;
    const s = await update("project:remove", { id: item.id });
    if (s && project === item.id) setProject(s.projects?.find((p) => p.kind === "arkelab-source")?.id || s.projects?.[0]?.id || "");
  };
  const shell = useShellLayout(sidebarCollapsed, (collapsed) => {
    setSidebarCollapsed(collapsed);
    if (api) update("preferences", { sidebarCollapsed: collapsed });
  }, { active: !nexusOpen });
  const start = async (provider, taskId, resumeId, model, effort) => {
    if (starting) return;
    setStarting(true);
    try {
      const s = await call("terminal:start", {
        projectId: project,
        provider,
        taskId,
        resumeId,
        model,
        effort,
      });
      if (s) {
        setActiveSession(s);
        setView("terminal");
        load();
      }
      return s;
    } finally {
      setStarting(false);
    }
  };
  if(nexusOpen)return <><TerminalCacheRetention sessions={state.sessions}/><Nexus state={state} call={call} refresh={load} TerminalPane={CachedTerminalPane} update={update} obscured={!!error} onExit={()=>setNexusOpen(false)} onCompany={()=>setView('organization')}/>{error&&<p className="nexus-error" role="alert" onClick={()=>setError('')}>{error}</p>}</>;
  return (
    <div className="app" data-shell-mode={shell.mode} data-sidebar={shell.collapsed ? (shell.overlay ? "drawer" : "rail") : "open"}>
      <TerminalCacheRetention sessions={state.sessions}/>
      {setup&&<SetupWizard initial={setup} state={state} call={call} refresh={load} error={error} clearError={()=>setError('')} onClose={()=>{setSetup(null);setError('');}} onProject={id=>{setProject(id);setView('terminal');}}/>}
      <Sidebar state={state} view={view} nav={nav} sessions={sessions.length} project={project} collapsed={shell.collapsed} rail={shell.rail} overlay={shell.overlay} onToggle={shell.toggle} onSelectView={setView} onSelectProject={setProject} onOpenPalette={() => setPalette(true)} onAdd={setSetup} onManage={() => setView("organization")} onRemoveProject={removeProject}/>
      <main>
        <header className="topbar">
          {shell.overlay && shell.collapsed && <button type="button" className="shell-drawer-open" aria-label={msg("m_f33339811597b043")} onClick={shell.toggle}><PanelLeftOpen size={17}/></button>}
          <div>{state.company?.name || msg("m_f9af85abf406f9a6")}<ChevronRight size={13} /> {current?.name || msg("m_30bcb5bccd3e2e26")}{" "}
            <ChevronRight size={13} />
            <strong>
              {(view==='legacy-packages'?msg("m_c5a0f21f7c529fcd"):view==='legacy-tools'?msg("m_178a30bb59b16115"):pageLabel(view)) || msg("m_e7d1edc741f30f48")}
            </strong>
          </div>
          <span className="environment">
            <span className="dot" />{msg("m_9d3f515f94f746cd")}</span>
          <button
            aria-label={msg("m_c8b2bd9527958899")}
            onClick={() => {
              if (current)
                update("layout:save", {
                  values: { inspector: !showInspector },
                });
              else {
                setInspector(!inspector);
                update("preferences", { inspector: !inspector });
              }
            }}
          >
            <PanelRightClose size={17} />
          </button>
          {current && (
            <details className="layout-menu" onToggle={e=>setLayoutOpen(e.currentTarget.open)}>
              <summary>{msg("m_0d47994a075ec4a8")}</summary>
              <div className="layout-controls">
                <strong>{current?.name}{msg("m_30c57e56376fa266")}</strong>
                <label>{msg("m_88ad535a1c0ce863")}<select
                    value={layout.dock || "right"}
                    onChange={(e) =>
                      update("layout:save", {
                        values: { dock: e.target.value },
                      })
                    }
                  >
                    <option value="right">{msg("m_93fc2a76ce9c57d1")}</option>
                    <option value="bottom">{msg("m_c4ce4c650806135a")}</option>
                  </select>
                </label>
                <label>{msg("m_507b557a7e212aac")}{layout.width || 252}{msg("m_6ee2cc105a677431")}<input
                    type="range"
                    min="200"
                    max="380"
                    defaultValue={layout.width || 252}
                    key={current.id + "width"}
                    onPointerUp={(e) =>
                      update("layout:save", {
                        values: { width: Number(e.currentTarget.value) },
                      })
                    }
                    onKeyUp={(e) =>
                      update("layout:save", {
                        values: { width: Number(e.currentTarget.value) },
                      })
                    }
                  />
                </label>
              </div>
            </details>
          )}
        </header>
        <div
          className={
            "workarea " + (layout.dock === "bottom" ? "dock-bottom" : "")
          }
        >
          <div className="canvas" data-view={view}>
            <div className="page-heading">
              <div>
                <h1>
                  {view === "overview"
                    ? msg("m_f3eee3609b821465")
                    : pageLabel(view) || msg("m_e7d1edc741f30f48")}
                </h1>
                <p>
                  {view === "overview"
                    ? msg("m_4c48849259344038")
                    : [
                        state.company?.name,
                        current?.name,
                      ]
                        .filter(Boolean)
                        .join(" / ") || msg("m_2253a9f8d4692fcc")}
                </p>
              </div>
              <div className="page-heading-actions">
                <button onClick={async()=>{if(await call('nexus:open'))setNexusOpen(true);}}><Layers size={16}/>{msg("m_594bd0a3547698c0")}</button>
                {!!state.projects.length&&<label className="workspace-switcher">{msg("m_7b321d627cb15a81")}<select aria-label={msg("m_114e38b92aca4656")} value={project} onChange={e=>setProject(e.target.value)}>{state.projects.map(p=><option key={p.id} value={p.id}>{displayProjectName(p, state.projects)}</option>)}</select></label>}
                {current&&view!=='terminal'&&<button onClick={()=>{const live=sessions.filter(s=>s.projectId===project).at(-1);if(live){setActiveSession(live);setView('terminal');}else start('shell');}}>{msg("m_bb7b6cab404af807")}</button>}
                {current&&<button onClick={()=>{setView('ide');setIdeOpenRequest(n=>n+1);}}>{msg("m_3f580e4d843a6097")}</button>}
              <button className="primary" onClick={() => setSetup({type:'project',company:true})}>
                <Plus size={16} />{msg("m_770ab21514018fbe")}</button>
              </div>
            </div>
            {viewGroup(view,state.preferences?.teamRoles)?.length>1&&<div className="view-tabs" role="tablist">{viewGroup(view,state.preferences?.teamRoles).map(id=><button key={id} role="tab" aria-selected={view===id} className={view===id?'selected':''} onClick={()=>setView(id)}>{pageLabel(id)}</button>)}</div>}
            {!['terminal','knowledge','usage','profiles','board','git'].includes(view)&&<ScreenGuide view={view} navigate={setView}/>}
            {current&&view==='knowledge'&&<ScopeNotes key={state.profile?.id+project} state={state} type="project" id={project} call={call} update={update} onConsult={()=>setSetup({type:'project',existingId:project})}/>}
            {quickNotice&&<p role="status" className="quick-notice">{quickNotice}</p>}
            {view==='ide'&&<IdePage key={state.profile?.id+project} project={project} call={call} update={update} obscured={palette||layoutOpen} autoOpen={ideOpenRequest} onAutoOpenHandled={()=>setIdeOpenRequest(0)}/>}
            {view==='routines'&&<RoutinesPage key={state.profile?.id} state={state} project={project} call={call} navigate={setView} onTerminal={session=>{setProject(session.projectId);setActiveSession(session);setView('terminal');load();}}/>}
            {!api && (
              <div className="notice">{msg("m_206609a82a7dc3a6")}</div>
            )}
            {error && (
              <div className="error" role="alert">
                {error}
                <button onClick={() => setError("")} aria-label={msg("m_9bea629630133bca")}>
                  <X size={15} />
                </button>
              </div>
            )}
            {view === "overview" && (
              <>
                <ApprovalInbox
                  state={state}
                  open={(projectId) => {
                    setProject(projectId);
                    setView("agents");
                  }}
                />
                <OverviewDashboard
                  state={state}
                  project={project}
                  query={call}
                  refresh={load}
                  navigate={setView}
                  switchProject={setProject}
                  openTask={(id) => {
                    setOpenTaskRequest(id + ":" + Date.now());
                    setView("board");
                  }}
                />
              </>
            )}
            {view === "terminal" && (
              <>
                {current ? <TerminalWorkspace key={project} teamRoles={!!state.preferences?.teamRoles} projectId={project} projectName={current.name} company={state.company} onOpenBoard={() => setView('board')} onOpenAccounts={() => setView('models')} onOpenGit={() => setView('git')} sessions={visibleSessions(state.sessions, project)} activeSessionId={activeSession?.id} canCreate={!!current && !starting && !terminalCapacity} starting={starting} call={call} update={update} onNewTerminal={start} onActiveSession={setActiveSession} onChanged={load} assistant={<TerminalAssistant key={state.profile?.id+project+activeSession?.id} state={state} project={project} session={activeSession} navigate={setView} call={call}/>} activity={<AiAccounts call={call} project={current} onResume={(provider,id)=>start(provider,null,id)} jobs={<TerminalJobs key={'jobs'+state.profile?.id+project} project={project} call={call} update={update} embedded/>} usage={<details className="terminal-usage"><summary>{msg("m_1882c2b98731e1bc")}</summary><UsagePage state={state} project={project} call={call} /></details>}/>} /> : <div className="terminal-empty"><TerminalSquare size={34} /><h2>{msg("m_14d055ee519274f1")}</h2><p>{msg("m_82534a275e377d0e")}</p><small>{msg("m_4b7c6d7c621b4d84")}</small></div>}
              </>
            )}
            {view === "board" && (
              <TaskBoardPanel
                state={state}
                selected={project}
                call={async (action, args) => update(action, args)}
                query={call}
                openTaskId={openTaskRequest}
                onOpenGit={() => setView("git")}
                onOpenIntegrations={() => setView("integrations")}
                refresh={load}
                task={task}
                setTask={setTask}
                focusTerminal={(sessionId) => {
                  const session = state.sessions.find((s) => s.id === sessionId);
                  if (session) setActiveSession(session);
                  setView("terminal");
                }}
              />
            )}
            {view === 'git' && <GitWorkspace key={state.profile?.id+project} project={project} state={state} call={call} onTerminal={()=>start('shell')} tasks={state.tasks.filter(t=>t.projectId===project)} onOpenTask={id=>{setOpenTaskRequest(id+':'+Date.now());setView('board');}}/>}
            {view === 'templates' && <ReusePage key={state.profile?.id} state={state} project={project} call={call} update={update} onAdvanced={()=>setView('legacy-packages')}/>}
            {view === 'tools' && <DailyFiles key={state.profile?.id+project} state={state} project={project} call={call} refresh={load} onAdvanced={()=>setView('legacy-tools')}/>}
            {view === 'ai-tools' && <AiToolsPage key={state.profile?.id+project} project={project} projectName={current?.name} globalNotes={state.scopeNotes?.['global:arkelab']} call={call} onOpenCompany={()=>setView('organization')}/>}
            {view === "legacy-packages" && (
              <>
                <div className="actions package-tabs">
                  <button
                    className={packageMode === "starter" ? "primary" : ""}
                    onClick={() => setPackageMode("starter")}
                  >{msg("m_c92a9d4480b3b928")}</button>
                  <button
                    className={packageMode === "existing" ? "primary" : ""}
                    onClick={() => setPackageMode("existing")}
                  >{msg("m_a7622d617e5e68c4")}</button>
                  <button
                    className={packageMode === "catalog" ? "primary" : ""}
                    onClick={() => setPackageMode("catalog")}
                  >{msg("m_d2bd51f603492f70")}</button>
                </div>
                {packageMode === "existing" && (
                  <>

                    <PackageOperations
                      state={state}
                      project={project}
                      call={call}
                      update={update}
                    />
                  </>
                )}
                {packageMode === "catalog" && (
                  <>

                    <FilePackages
                      key={state.profile?.id + project}
                      state={state}
                      project={project}
                      call={call}
                      update={update}
                    />
                  </>
                )}
              </>
            )}
            {view === "legacy-packages" && packageMode === "starter" && (
              <section className="template-workshop">
                <div className="template-banner">
                  <Boxes size={30} />
                  <h2>{msg("m_db41a678279906cf")}</h2>
                  <p>{msg("m_03410094477aa9b5")}</p>
                </div>
                <div className="template-detail">
                  <div>
                    <span className="tag">{msg("m_29db96dad91c4a61")}</span>
                    <h2>{msg("m_03749eab181fca90")}</h2>
                    <p>{msg("m_ce99492f25faf67d")}</p>
                    <ul>
                      <li>{msg("m_ed11868669c593d8")}</li>
                      <li>{msg("m_ddcc1314fa8259f2")}</li>
                      <li>{msg("m_cb758fe9221cc36e")}</li>
                    </ul>
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setPlan(await call("template:plan", { name: template }));
                    }}
                  >
                    <label htmlFor="template-name">{msg("m_5608987045ee230d")}</label>
                    <input
                      id="template-name"
                      value={template}
                      onChange={(e) => {
                        setTemplate(e.target.value);
                        setPlan(null);
                      }}
                      placeholder={msg("m_e38ba2b6d1e1b28b")}
                      required
                    />
                    <small>{msg("m_196312262702a331")}</small>
                    <label>{msg("m_c2d763165bfbd6ef")}<input aria-label={msg("m_e06ab62b29fb49b6")} value={templatePurpose} maxLength={1500} onChange={e=>setTemplatePurpose(e.target.value)}/></label>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={templateGit}
                        onChange={(e) => {
                          setTemplateGit(e.target.checked);
                          setPlan(null);
                        }}
                      />{msg("m_ab8c4d9a59c7079d")}</label>
                    <button className="primary">{msg("m_99d5cc3b66a59690")}<ArrowUpRight size={15} />
                    </button>
                  </form>
                </div>
                {plan && (
                  <div className="plan">
                    <h3>{msg("m_ee3b20980d291295")}</h3>
                    {plan.files.map((f) => (
                      <p key={f}>
                        <Plus size={14} />
                        <code>
                          {plan.name}/{f}
                        </code>
                      </p>
                    ))}
                    <p>{msg("m_863aa4f4d134d930")}{templateGit
                        ? msg("m_19d0985a56e1d76e")
                        : msg("m_793db62f8959b2dd")}
                    </p>
                    <button
                      className="primary"
                      onClick={async () => {
                        const s = await update("template:create", {
                          name: template,
                          gitInit: templateGit,
                          purpose:templatePurpose,
                        });
                        if (s) {
                          setProject(s.projects.at(-1)?.id || project);
                          setView("overview");
                        }
                      }}
                    >{msg("m_fdc9780293ae5812")}<ArrowDownToLine size={15} />
                    </button>
                  </div>
                )}
              </section>
            )}

            {view === "profiles" && (
              <AccountsPage
                state={state}
                update={update}
                call={call}
                refresh={load}
              />
            )}
            {view === "organization" && (
              <CompanyPage state={state} project={project} call={call} refresh={load} onOpenTools={()=>setView('ai-tools')} onProjectChange={setProject} />
            )}
            {view === "knowledge" && (
              <KnowledgePage
                state={state}
                project={project}
                update={update}
                call={call}
              />
            )}
            {view === "legacy-tools" && (
              <ToolsPage
                state={state}
                project={project}
                call={call}
                refresh={load}
              />
            )}
            {view === "integrations" && (
              <IntegrationsPage
                key={state.profile?.id}
                state={state}
                project={project}
                update={update}
                call={call}
              />
            )}
            {view === "models" && (
              <ModelEndpointsPage
                key={state.profile?.id + project}
                state={state}
                project={project}
                call={call}
                update={update}
                refresh={load}
                start={start}
              />
            )}
            {view === "storage" && (
              <StoragePage
                key={state.profile?.id}
                state={state}
                call={call}
                update={update}
              />
            )}
            {view === "settings" && (
              <section className="settings">
                <h2>{msg("m_2a2ad86bf2765110")}</h2>
                <p>{msg("m_09a2ac3d6ed8757a")}</p>
                <label className="setting setting-toggle">
                  <span>{msg("m_e806a22a0827ee23")}<small>{msg("m_4004006a28649abe")}</small></span>
                  <input type="checkbox" checked={!!state.preferences?.teamRoles} onChange={(e) => update("preferences", { teamRoles: e.target.checked })} />
                </label>
                {[
                  [
                    "Automatic workflow",
                    `${state.workflows?.filter((w) => w.automatic && !["completed", "failed", "cancelled"].includes(w.status)).length || 0} active records`,
                  ],
                  [
                    "Auto-continue after limit",
                    `${state.agentSessions?.filter((r) => r.status !== "disconnected" && r.policy?.autoResume).length || 0} active sessions`,
                  ],
                  ["Automatic provider switching", "Closed"],
                  ["Hidden model calls", "None"],
                  ["App channel", state.channel === 'stable' ? 'ArkeLab · Main version' : 'ArkeLab · Development / preview'],
                  [
                    "Token and quota measurement",
                    "Measured if Codex app-server / Ollama reports it; unknown for CLI",
                  ],
                  [
                    "Isolation",
                    "Local user permissions; no sandbox provided",
                  ],
                  [
                    "Process lifecycle",
                    state.preferences?.keepTerminalsOnClose !== false
                      ? "Terminals are kept on close; services and recipes stop"
                      : "Live while the window reloads; ends when the app closes",
                  ],
                ].map(([l, v]) => (
                  <div className="setting" key={l}>
                    <span>{l}</span>
                    <strong>{v}</strong>
                  </div>
                ))}
              </section>
            )}
            <footer>
              <span>
                <span className="dot" />{msg("m_5ec7d15b325f9c78")}</span>
              <span>{msg("m_b814a4d8a54da961")}</span>
              <span>
                {state.previewLabel
                  ? msg("m_1fef79c5665bb524", { value0: (state.channel === "personal" ? "Personal" : "Preview"), value1: (state.previewLabel) })
                  : msg("m_f6e0447f5230eb69")}{" "}
                / {version}
              </span>
            </footer>
          </div>
          {showInspector && (
            <aside
              className="inspector"
              style={
                layout.dock !== "bottom" && layout.width
                  ? { width: layout.width }
                  : undefined
              }
            >
              <div className="section-header">
                <h2>{msg("m_816d65211cc4607e")}</h2>
                <Layers size={16} />
              </div>
              <div className="context-identity">
                <Mark />
                <h3>{current?.name || msg("m_6deccb270ef1fc29")}</h3>
                <p>
                  {[state.company?.name, ...(state.company?.projectTeams?.[project]?.templateIds || []).map(id => state.company.templates.find(item => item.id === id)?.name)]
                    .filter(Boolean)
                    .join(" / ")}
                </p>
              </div>
              <div className="context-group">
                <h3>{msg("m_dce27252948bb815")}</h3>
                <div className="mode">
                  <span className="dot" />{" "}
                  {view === "terminal" &&
                  activeSession &&
                  sessions.some((s) => s.id === activeSession.id) &&
                  activeSession.provider !== "shell"
                    ? msg("m_11b39c93777e8f1f")
                    : sessions.some(
                          (s) =>
                            s.projectId === project && s.provider !== "shell",
                        )
                      ? msg("m_296e71a396fdd4cf")
                      : state.agentSessions?.some(
                            (s) =>
                              s.projectId === project &&
                              [
                                "starting",
                                "running",
                                "waiting-approval",
                              ].includes(s.status),
                          )
                        ? msg("m_11b39c93777e8f1f")
                        : msg("m_c722e9996e88dfa8")}
                </div>
                <p>{msg("m_7ba9b4e552f47cbd")}</p>
              </div>
              <div className="context-group">
                <h3>{msg("m_df977da746404287")}</h3>
                {["Claude Code", "Codex"].map((p) => (
                  <div className="provider" key={p}>
                    <TerminalSquare size={16} />
                    <span>{p}</span>
                    <span className="tag">{msg("m_0937fcb37691e703")}</span>
                  </div>
                ))}
                <p>{msg("m_2805fbc083a384f9")}</p>
              </div>
              <div className="context-group">
                <h3>{msg("m_ce5b11a15f81a662")}</h3>
                <div className="context-fact">
                  <Check size={14} />{msg("m_638a989bdc8040ea")}</div>
                <div className="context-fact">
                  <Check size={14} />{msg("m_6e36672dc4728dc3")}</div>
                <div className="context-fact">
                  <Check size={14} />{msg("m_6bccf13e4c46fe87")}</div>
              </div>
              <div className="inspector-note">
                <GitBranch size={18} />
                <p>{msg("m_7746f14fee6d353b")}<br />
                  <strong>{msg("m_3c3aa792e65fb590")}</strong>
                </p>
              </div>
            </aside>
          )}
        </div>
      </main>
      {palette && (
        <div className="overlay" onClick={() => setPalette(false)}>
          <section
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label={msg("m_5007727f9fd2dc87")}
            onKeyDown={(e) => {
              if (e.key !== "Tab") return;
              const fields = [
                ...e.currentTarget.querySelectorAll("input,button"),
              ].filter((n) => !n.disabled);
              const first = fields[0],
                last = fields.at(-1);
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last?.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first?.focus();
              }
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <Search size={18} />
              <input
                autoFocus
                aria-label={msg("m_31b6bd152387ca45")}
                placeholder={msg("m_62aee1cfa3084b88")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button onClick={() => setPalette(false)}>{msg("m_52f878edb34fa14f")}</button>
            </div>
            {pages
              .filter((n) =>
                n[1]
                  .toLocaleLowerCase(locale)
                  .includes(search.toLocaleLowerCase(locale)),
              )
              .map(([id, l, Icon]) => (
                <button
                  key={id}
                  onClick={() => {
                    setView(id);
                    setPalette(false);
                    setSearch("");
                  }}
                >
                  <Icon size={18} />
                  {l}
                  <ArrowUpRight size={15} />
                </button>
              ))}
          </section>
        </div>
      )}
    </div>
  );
}
registerTerminalPane(TerminalPane);
createRoot(document.getElementById("root")).render(<App />);
