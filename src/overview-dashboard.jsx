import { displayProjectName } from "./project-list.jsx";
import { msg } from './i18n.mjs';
import React, { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, Ban, Clock, Eye, FolderGit2, GitBranch, GitMerge, ShieldCheck, TerminalSquare, TrendingDown, TrendingUp, Flame, Sparkles, RefreshCw } from "lucide-react";
import { burndown } from "./task-board-panel.jsx";
import { cardKey } from "./card-key.mjs";
import "./overview-dashboard.css";

const statusLabels = {
  todo: "Todo",
  triage: "Triage",
  ready: "Ready",
  in_progress: "In Progress",
  in_review: "In Review",
  in_test: "In Test",
  blocked: "Blocked",
  done: "Done",
  cancelled: "Cancelled",
};
const closed = ["done", "cancelled"];
const fieldLabels = { created: "created", status: "changed the status", comment: "commented", merged: "marked as merged into the main branch", assignee: "assigned", sprintId: "added to sprint", title: "changed the title", priority: "changed the priority" };
const dayMs = 86400000;
const startOfDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};
function ago(value) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (!Number.isFinite(minutes)) return "";
  const format = new Intl.RelativeTimeFormat("tr", { numeric: "auto" });
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 1440) return format.format(-Math.round(minutes / 60), "hour");
  return format.format(-Math.round(minutes / 1440), "day");
}

function TaskRow({ task, onOpen, note }) {
  return (
    <button type="button" className="ov-task" data-status={task.status} onClick={() => onOpen(task.id)}>
      <i />
      <span className="ov-key">{cardKey(task)}</span>
      <span className="ov-title">{task.title}</span>
      <small>{note || statusLabels[task.status]}</small>
    </button>
  );
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Counts up to a number when it first appears or changes.
function CountUp({ value, suffix = "" }) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reducedMotion()) {
      setShown(value);
      return;
    }
    const start = performance.now(), base = from.current, span = 700;
    let frame;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / span);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(base + (value - base) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown + suffix;
}

const segments = [
  ["todo", "Todo"],
  ["ready", "Ready"],
  ["in_progress", "In Progress"],
  ["in_review", "In Review"],
  ["in_test", "In Test"],
  ["blocked", "Blocked"],
  ["done", "Done"],
];

// Burndown with an area under the remaining line, a self-drawing stroke and a pulsing "today" point.
function LiveBurndown({ sprint, tasks }) {
  const [hover, setHover] = useState(null);
  const data = burndown(sprint, tasks);
  if (!data?.total) return <p className="ov-muted">{msg("m_f356f0352d58b688")}</p>;
  const w = 460, h = 150, pad = { l: 26, r: 10, t: 10, b: 20 };
  const n = data.points.length - 1 || 1;
  const sx = (i) => pad.l + (i / n) * (w - pad.l - pad.r);
  const sy = (v) => pad.t + (1 - v / data.total) * (h - pad.t - pad.b);
  const actual = data.points.map((p, i) => ({ ...p, i })).filter((p) => p.remaining !== null);
  const line = actual.map((p, i) => (i ? "L" : "M") + sx(p.i) + " " + sy(p.remaining)).join(" ");
  const area = actual.length ? line + ` L ${sx(actual.at(-1).i)} ${h - pad.b} L ${sx(actual[0].i)} ${h - pad.b} Z` : "";
  const last = actual.at(-1);
  const focus = hover !== null ? data.points[hover] : null;
  return (
    <div className="ov-burn">
      <div className="ov-legend">
        <span><i className="actual" />{msg("m_c5077a31338dc875")}</span>
        <span><i className="ideal" />{msg("m_6b0eab23e48be9cc")}</span>
        {focus && (
          <b>
            {focus.day.toLocaleDateString("en-US", { day: "numeric", month: "short" }) + msg("m_e54c47d04ca4a047") + (focus.remaining ?? "—") + msg("m_d8a799f176f06bf4") + Math.round(focus.ideal) + msg("m_b5e6b6bd2d493580")}
          </b>
        )}
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={msg("m_25a204e6b9f398b1") + data.total + msg("m_2cb1b77dcfe2cab6") + (last?.remaining ?? data.total)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - box.left) / box.width) * w;
          setHover(Math.max(0, Math.min(n, Math.round(((x - pad.l) / (w - pad.l - pad.r)) * n))));
        }}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="ov-burn-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d6a584" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#d6a584" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={w - pad.r} y1={sy(data.total * f)} y2={sy(data.total * f)} className="grid" />
            <text x={pad.l - 6} y={sy(data.total * f) + 3} textAnchor="end">{Math.round(data.total * f)}</text>
          </g>
        ))}
        <text x={pad.l} y={h - 5}>{data.points[0].day.toLocaleDateString("en-US", { day: "numeric", month: "short" })}</text>
        <text x={w - pad.r} y={h - 5} textAnchor="end">{data.points.at(-1).day.toLocaleDateString("en-US", { day: "numeric", month: "short" })}</text>
        <path d={`M ${sx(0)} ${sy(data.total)} L ${sx(n)} ${sy(0)}`} className="ideal" />
        {area && <path d={area} className="area" fill="url(#ov-burn-fill)" />}
        {line && <path d={line} className="actual" pathLength="1" />}
        {last && (
          <g className="today">
            <circle cx={sx(last.i)} cy={sy(last.remaining)} r="9" className="pulse" />
            <circle cx={sx(last.i)} cy={sy(last.remaining)} r="4.5" className="dot" />
          </g>
        )}
        {focus && (
          <g>
            <line x1={sx(hover)} x2={sx(hover)} y1={pad.t} y2={h - pad.b} className="cross" />
            {focus.remaining !== null && <circle cx={sx(hover)} cy={sy(focus.remaining)} r="4" className="dot" />}
          </g>
        )}
      </svg>
    </div>
  );
}

function SprintHero({ sprint, tasks, onBoard }) {
  if (!sprint)
    return (
      <section className="ov-card ov-sprint ov-sprint-empty">
        <header>
          <h2>{msg("m_55e5a9d9859abec0")}</h2>
          <button type="button" className="ov-link" onClick={onBoard}>{msg("m_62a43a84a6db8cbc")}<ArrowUpRight size={13} />
          </button>
        </header>
        <p className="ov-muted">{msg("m_9859a29bdb6cf714")}</p>
      </section>
    );
  const list = tasks.filter((task) => task.sprintId === sprint.id);
  const points = (items) => items.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
  const done = list.filter((task) => task.status === "done");
  const total = points(list);
  const work = total ? points(done) / total : list.length ? done.length / list.length : 0;
  const today = startOfDay(Date.now());
  const start = sprint.startAt ? startOfDay(sprint.startAt) : today;
  const end = sprint.endAt ? startOfDay(sprint.endAt) : null;
  const span = end ? Math.max(1, Math.round((end - start) / dayMs)) : null;
  const elapsed = span ? Math.min(span, Math.max(0, Math.round((today - start) / dayMs))) : null;
  const time = span ? elapsed / span : null;
  const daysLeft = end ? Math.round((end - today) / dayMs) : null;
  // Ahead when the share of finished work beats the share of sprint time used.
  const pace = time === null ? null : work - time;
  const r = 52, c = 2 * Math.PI * r;
  const counts = segments.map(([status, label]) => [status, label, list.filter((task) => task.status === status).length]).filter(([, , n]) => n);
  return (
    <section className="ov-card ov-sprint">
      <header>
        <span className="ov-live-dot" aria-hidden="true" />
        <h2>{sprint.name}</h2>
        {daysLeft !== null && (
          <span className="ov-chip" data-tone={daysLeft < 0 ? "bad" : daysLeft <= 2 ? "warn" : undefined}>
            <Clock size={12} />
            {daysLeft >= 0 ? daysLeft + msg("m_fbf05891b0af83b1") : -daysLeft + msg("m_4be42e1e40857611")}
          </span>
        )}
        {pace !== null && (
          <span className="ov-chip" data-tone={pace >= 0.05 ? "good" : pace <= -0.1 ? "bad" : undefined}>
            {pace >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
            {pace >= 0.05 ? msg("m_51e8f8aa83648de7") : pace <= -0.1 ? msg("m_4259a80ed0cefb96") : msg("m_35c819cd6d9c96df")}
          </span>
        )}
        <button type="button" className="ov-link" onClick={onBoard}>{msg("m_62a43a84a6db8cbc")}<ArrowUpRight size={13} />
        </button>
      </header>
      <div className="ov-sprint-body">
        <div className="ov-ring" role="img" aria-label={msg("m_46bba8855938904c") + Math.round(work * 100)}>
          <svg viewBox="0 0 128 128">
            <circle cx="64" cy="64" r={r} className="track" />
            {time !== null && <circle cx="64" cy="64" r={r + 8} className="time" style={{ strokeDasharray: 2 * Math.PI * (r + 8), strokeDashoffset: 2 * Math.PI * (r + 8) * (1 - time) }} />}
            <circle cx="64" cy="64" r={r} className="value" style={{ strokeDasharray: c, strokeDashoffset: c * (1 - work) }} />
          </svg>
          <div>
            <strong>
              <CountUp value={Math.round(work * 100)} suffix="%" />
            </strong>
            <small>{total ? points(done) + " / " + total + msg("m_b5e6b6bd2d493580") : done.length + " / " + list.length + msg("m_49afff7a546aaaba")}</small>
          </div>
        </div>
        <div className="ov-sprint-main">
          {sprint.goal && (
            <p className="ov-goal">
              <Flame size={13} />
              {sprint.goal}
            </p>
          )}
          {time !== null && (
            <div className="ov-timebar">
              <span>{msg("m_c9a878720fa5299d")}</span>
              <div>
                <i style={{ width: time * 100 + "%" }} />
              </div>
              <small>{elapsed + "/" + span + msg("m_5dfbedd40bfbf5f8")}</small>
            </div>
          )}
          <div className="ov-stack" role="img" aria-label={msg("m_6072657b8c8362f9")}>
            {counts.map(([status, label, n], i) => (
              <i key={status} data-status={status} title={label + ": " + n} style={{ flexGrow: n, animationDelay: i * 70 + "ms" }} />
            ))}
          </div>
          <div className="ov-status-row">
            {counts.map(([status, label, n]) => (
              <span key={status} data-status={status}>
                <i />
                {label} <b>{n}</b>
              </span>
            ))}
          </div>
          <LiveBurndown sprint={sprint} tasks={tasks} />
        </div>
      </div>
    </section>
  );
}

// The overview answers "what needs me now" for the selected project, from the board and the repository.
function DailyBriefingCard({query}){
  const [record,setRecord]=useState(null),[busy,setBusy]=useState(false);
  useEffect(()=>{let live=true;query('briefing:status',{},true).then(value=>{if(live)setRecord(value||null);});return()=>{live=false;};},[]);
  useEffect(()=>{if(record?.status!=='running')return;let live=true;const timer=setInterval(async()=>{const value=await query('briefing:status',{id:record.id},true);if(live&&value)setRecord(value);},1000);return()=>{live=false;clearInterval(timer);};},[record?.id,record?.status]);
  const generate=async()=>{setBusy(true);try{const result=await query('briefing:start',{});if(result)setRecord({id:result.id,status:'running',date:new Date().toLocaleDateString('sv-SE')});}finally{setBusy(false);}};
  const sections=[['done','Done today'],['doing','In progress now'],['next','Up next'],['attention','Caution']];
  return <section className="ov-card ov-briefing" aria-label={msg("m_4f02c2a06cdc4a40")}><header><span className="ov-briefing-mark"><Sparkles size={16}/></span><div><h2>{msg("m_4f02c2a06cdc4a40")}</h2><small>{msg("m_df3060c3c06ec3c2")}</small></div><span className="ov-briefing-model">{msg("m_de82ab0bc1fcb3ab")}</span><button type="button" className="ov-link" disabled={busy||record?.status==='running'} onClick={generate}>{record?.status==='completed'?<RefreshCw size={13}/>:<Sparkles size={13}/>} {record?.status==='completed'?msg("m_a80e947bda14d13b"):msg("m_82189cb1d137df0b")}</button></header>
    {!record&&<p className="ov-muted">{msg("m_6ab959c566a543c6")}</p>}
    {record?.status==='running'&&<div className="ov-briefing-loading" role="status"><span className="ov-live-dot"/>{msg("m_02c6900da97a071a")}<button type="button" onClick={async()=>{const value=await query('briefing:cancel',{id:record.id});if(value)setRecord(value);}}>{msg("m_5769a8f8aecd479c")}</button></div>}
    {['failed','interrupted'].includes(record?.status)&&<p className="ov-briefing-error" role="alert">{record.error||msg("m_5248cdf8c02159cb")}{msg("m_384d3955f4d539b7")}</p>}
    {record?.status==='cancelled'&&<p className="ov-muted">{msg("m_91643e6999038ff2")}</p>}
    {record?.status==='completed'&&record.result&&<><p className="ov-briefing-summary">{record.result.summary}</p><div className="ov-briefing-sections">{sections.map(([key,title])=>record.result[key]?.length?<div key={key} data-kind={key}><h3>{title}</h3><ul>{record.result[key].map((item,index)=><li key={index}>{item}</li>)}</ul></div>:null)}</div><small className="ov-briefing-time">{new Date(record.finishedAt||record.result.factsAt).toLocaleString('en-US')}{msg("m_784c0f069c4c48a9")}</small></>}
  </section>;
}
export function OverviewDashboard({ state, project, query, refresh, navigate, openTask, switchProject }) {
  const [git, setGit] = useState(null);
  const [jiraSprint, setJiraSprint] = useState(null);
  const current = state.projects.find((item) => item.id === project);
  useEffect(() => {
    let live = true;
    setGit(null);
    if (project) {
      query("git:summary", { projectId: project }).then((result) => live && setGit(result || null));
      // Runs the board's Git automation too, so merged/in-progress flags are current here.
      query("task:git-links", { projectId: project }).then((result) => live && result?.changed && refresh?.());
    }
    return () => {
      live = false;
    };
  }, [project]);
  useEffect(() => {
    let live = true;
    setJiraSprint(null);
    if (!project) return () => { live = false; };
    const updateSprint = () => query("task:active-sprint", { projectId: project }, true)
      .then((result) => { if (live) setJiraSprint(result || null); });
    updateSprint();
    const timer = setInterval(updateSprint, 60000);
    return () => { live = false; clearInterval(timer); };
  }, [project]);
  if (!current)
    return (
      <div className="ov"><DailyBriefingCard query={query}/><section className="ov-empty">
        <FolderGit2 size={22} />
        <p>{msg("m_d911a6be4ee6a54a")}</p>
      </section></div>
    );
  const me = state.identity?.username || state.profile?.name || null;
  const tasks = state.tasks.filter((task) => task.projectId === project);
  const open = tasks.filter((task) => !closed.includes(task.status));
  const today = startOfDay(Date.now());
  const late = open.filter((task) => task.dueAt && startOfDay(task.dueAt) < today);
  const blocked = open.filter((task) => task.status === "blocked");
  const review = open.filter((task) => ["in_review", "in_test"].includes(task.status));
  const mergedNotDone = open.filter((task) => task.merged === true);
  const mine = me ? open.filter((task) => [task.assignee, task.roles?.developer, task.roles?.tester, task.roles?.pm].includes(me)) : [];
  const sessions = state.sessions.filter((session) => session.projectId === project && session.status === "running");
  const approvals = (state.approvals || []).filter((approval) => approval.status === "pending");
  const sprint = jiraSprint || (state.sprints || []).find((item) => item.projectId === project && item.status === "active");
  const byKey = new Map(tasks.filter((task) => cardKey(task)).map((task) => [cardKey(task).toUpperCase(), task]));
  const cardsIn = (text) => [...new Set([...String(text || "").matchAll(/\b([A-Za-z][A-Za-z0-9]{0,9}-\d+)\b/g)].map((m) => m[1].toUpperCase()))].map((key) => byKey.get(key)).filter(Boolean);
  const activity = tasks
    .flatMap((task) => (task.history || []).map((entry) => ({ ...entry, task })))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, 8);
  const attention = [
    ...approvals.map((approval) => ({ id: "a" + approval.id, icon: ShieldCheck, text: "Waiting for approval: " + (approval.title || approval.tool || approval.kind || "requests"), go: () => navigate("agents") })),
    ...late.map((task) => ({ id: "l" + task.id, icon: Clock, tone: "bad", text: cardKey(task) + " late · " + new Date(task.dueAt).toLocaleDateString("en-US"), go: () => openTask(task.id) })),
    ...blocked.map((task) => ({ id: "b" + task.id, icon: Ban, tone: "bad", text: cardKey(task) + " engellendi: " + task.title, go: () => openTask(task.id) })),
    ...mergedNotDone.map((task) => ({ id: "m" + task.id, icon: GitMerge, tone: "good", text: cardKey(task) + " on the main branch; waiting to be moved to Done", go: () => openTask(task.id) })),
    ...review.map((task) => ({ id: "r" + task.id, icon: Eye, text: cardKey(task) + " " + statusLabels[task.status] + " · " + task.title, go: () => openTask(task.id) })),
  ];
  const stats = [
    ["Open work", open.length, () => navigate("board")],
    ["In progress", tasks.filter((task) => task.status === "in_progress").length, () => navigate("board")],
    ["In review", review.length, () => navigate("board")],
    ["Late", late.length, () => navigate("board"), late.length > 0],
    ["Changed files", git?.repository ? git.files.length : "—", () => navigate("git")],
    ["Live terminal", sessions.length, () => navigate("terminal")],
  ];
  return (
    <div className="ov">
      <DailyBriefingCard query={query}/>
      <div className="ov-stats">
        {stats.map(([label, value, go, alert]) => (
          <button key={label} type="button" className="ov-stat" data-alert={alert || undefined} onClick={go}>
            <span>{label}</span>
            <strong>{typeof value === "number" ? <CountUp value={value} /> : value}</strong>
          </button>
        ))}
      </div>
      <div className="ov-grid">
        <SprintHero sprint={sprint} tasks={tasks} onBoard={() => navigate("board")} />
        <section className="ov-card ov-git">
          <header>
            <h2>{msg("m_582095fbe4c349d0")}</h2>
            <button type="button" className="ov-link" onClick={() => navigate("git")}>{msg("m_fb816c9e4928bc9a")}<ArrowUpRight size={13} />
            </button>
          </header>
          {!git ? (
            <p className="ov-muted">{msg("m_1187ee5ebeae6d77")}</p>
          ) : !git.repository ? (
            <p className="ov-muted">{msg("m_be6e6a859ac4f3df")}</p>
          ) : (
            <>
              <div className="ov-branch">
                <GitBranch size={15} />
                <strong>{git.branch || msg("m_b5180223165af358")}</strong>
                {git.ahead === null ? (
                  <small>{msg("m_dfb3085e65a883f7")}</small>
                ) : (
                  <small>
                    <ArrowUp size={12} />
                    {git.ahead}
                    <ArrowDown size={12} />
                    {git.behind}
                  </small>
                )}
                {git.files.length > 0 && <span className="ov-pill">{git.files.length + msg("m_e5a6a6c0e15a6210")}</span>}
              </div>
              <ul className="ov-commits">
                {(git.graph || []).slice(0, 6).map((commit) => (
                  <li key={commit.hash}>
                    <code>{commit.shortHash}</code>
                    <span className="ov-title">{commit.subject}</span>
                    {cardsIn(commit.subject).map((task) => (
                      <button key={task.id} type="button" className="ov-card-link" onClick={() => openTask(task.id)}>
                        {cardKey(task)}
                      </button>
                    ))}
                    <small>{commit.author + " · " + ago(commit.date)}</small>
                  </li>
                ))}
              </ul>
              {!git.graph?.length && <p className="ov-muted">{msg("m_bbef62a0660ad871")}</p>}
            </>
          )}
        </section>
        <section className="ov-card">
          <header>
            <h2>{msg("m_b0a9daf43e36dc4d")}</h2>
            <small>{attention.length ? attention.length + msg("m_580724495ef17f9f") : ""}</small>
          </header>
          {attention.slice(0, 8).map(({ id, icon: Icon, tone, text, go }) => (
            <button key={id} type="button" className="ov-attention" data-tone={tone} onClick={go}>
              <Icon size={14} />
              <span className="ov-title">{text}</span>
              <ArrowUpRight size={13} />
            </button>
          ))}
          {!attention.length && (
            <p className="ov-muted">
              <ShieldCheck size={14} />{msg("m_984767c159c34e4d")}</p>
          )}
        </section>
        <section className="ov-card">
          <header>
            <h2>{me ? msg("m_bf8a8b17ee72c2c5") : msg("m_6f67400d133acbff")}</h2>
            <small>{me || ""}</small>
          </header>
          {(me ? mine : open.filter((task) => !task.assignee)).slice(0, 8).map((task) => (
            <TaskRow key={task.id} task={task} onOpen={openTask} note={task.dueAt ? statusLabels[task.status] + " · " + new Date(task.dueAt).toLocaleDateString("en-US", { day: "numeric", month: "short" }) : undefined} />
          ))}
          {!(me ? mine : open.filter((task) => !task.assignee)).length && <p className="ov-muted">{msg("m_90554ff886f2f5a0")}</p>}
        </section>
        <section className="ov-card">
          <header>
            <h2>{msg("m_765aeeff49749cdb")}</h2>
          </header>
          <ul className="ov-activity">
            {activity.map((entry, i) => (
              <li key={entry.at + i}>
                <button type="button" onClick={() => openTask(entry.task.id)}>
                  <b>{entry.actor || msg("m_f63564ddf32b76a5")}</b>
                  {" " + (fieldLabels[entry.field] || msg("m_7aa2f9ea6ad04af0")) + " · "}
                  <span className="ov-key">{cardKey(entry.task)}</span>
                  {entry.field === "status" && entry.to ? " → " + (statusLabels[entry.to] || entry.to) : ""}
                </button>
                <small>{ago(entry.at)}</small>
              </li>
            ))}
          </ul>
          {!activity.length && <p className="ov-muted">{msg("m_aca4ed671db38256")}</p>}
        </section>
        <section className="ov-card">
          <header>
            <h2>{msg("m_30bcb5bccd3e2e26")}</h2>
            <small>{state.projects.length}</small>
          </header>
          {state.projects.map((item) => {
            const live = state.sessions.filter((session) => session.projectId === item.id && session.status === "running").length;
            return (
              <button key={item.id} type="button" className="ov-project" data-current={item.id === project || undefined} onClick={() => switchProject(item.id)}>
                <FolderGit2 size={15} />
                <span className="ov-title">
                  <strong>{displayProjectName(item, state.projects)}</strong>
                  <small title={item.path}>{item.path}</small>
                </span>
                <small>{state.tasks.filter((task) => task.projectId === item.id && !closed.includes(task.status)).length + msg("m_39004394018b885c")}</small>
                {live > 0 && (
                  <small className="ov-live">
                    <TerminalSquare size={12} />
                    {live}
                  </small>
                )}
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
}
