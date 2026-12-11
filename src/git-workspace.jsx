import { msg } from "./i18n.mjs";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Cloud,
  GitBranch,
  GitMerge,
  Lock,
  Minus,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  Tag,
  X,
} from "lucide-react";
import { edgePath, laneColor, layoutGraph } from "./git-graph.mjs";
import "./git-workspace.css";
import { cardKey } from "./card-key.mjs";

const rowHeight = 34;
const laneWidth = 16;
const taskBranch = name => name.match(/^arkelab\/[a-z0-9_-]+-(arke-\d+)(?:-|$)/i)?.[1]?.toUpperCase() || null;
const statusName = (status) =>
  status.includes("U")
    ? "Conflict"
    : status === "??"
      ? "New file"
      : status.includes("D")
        ? "Deleted"
        : status.includes("R")
          ? "Renamed"
          : status.includes("A")
            ? "New file"
            : "Edited";
const statusLetter = (status) =>
  status.includes("U") ? "U" : status === "??" ? "A" : status.replace(/[ ?]/g, "").slice(0, 1) || "M";

// "HEAD -> main", "tag: v1", "origin/main" → typed badges.
function parseRefs(refs, remoteNames) {
  return refs.map((ref) => {
    if (ref === "HEAD") return { name: "HEAD", kind: "head" };
    if (ref.startsWith("HEAD -> ")) return { name: ref.slice(8), kind: "local", head: true };
    if (ref.startsWith("tag: ")) return { name: ref.slice(5), kind: "tag" };
    return { name: ref, kind: remoteNames.has(ref) ? "remote" : "local" };
  });
}

function when(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "";
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (minutes < 60) return relative.format(-minutes, "minute");
  if (minutes < 60 * 24) return relative.format(-Math.round(minutes / 60), "hour");
  if (minutes < 60 * 24 * 7) return relative.format(-Math.round(minutes / 1440), "day");
  return date.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
}

function Avatar({ name }) {
  let hue = 0;
  for (const char of String(name || "")) hue = (hue * 31 + char.charCodeAt(0)) % 360;
  const parts = String(name || "?").trim().split(/\s+/);
  return (
    <span className="gk-avatar" style={{ "--hue": hue }} title={name}>
      {((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?"}
    </span>
  );
}

function DiffText({ text }) {
  return (
    <pre className="gk-diff">
      {String(text || "")
        .split("\n")
        .map((line, i) => (
          <span
            key={i}
            data-kind={
              line.startsWith("@@")
                ? "hunk"
                : line.startsWith("+") && !line.startsWith("+++")
                  ? "add"
                  : line.startsWith("-") && !line.startsWith("---")
                    ? "del"
                    : /^(diff |index |\+\+\+|---)/.test(line)
                      ? "meta"
                      : undefined
            }
          >
            {line + "\n"}
          </span>
        ))}
    </pre>
  );
}

// A diff read by the project's local review model (Local models → Code review): only the visible text is sent.
function LocalDiffReview({ project, state, call, text }) {
  const [busy, setBusy] = useState(false), [answer, setAnswer] = useState("");
  const chosen = state?.projects?.find((item) => item.id === project)?.localModels?.review;
  const endpoint = state?.modelEndpoints?.find((item) => item.id === chosen?.endpointId);
  const ready = !!(chosen && endpoint?.models?.some((item) => item.name === chosen.model));
  const review = async () => {
    if (!ready || busy || !text) return;
    setBusy(true); setAnswer("");
    try {
      const result = await call("model:generate", { id: chosen.endpointId, projectId: project, model: chosen.model, prompt: "Review the git diff below in English. Give errors, risks, missing tests and short suggestions as bullet points. Rely only on this text; don't ask to read files or run commands.\n\n" + text.slice(0, 14000) });
      if (result) setAnswer(result.response);
    } finally { setBusy(false); }
  };
  return <section className="local-diff-review">
    <strong>{msg("m_dd40249a2022f5ce")}</strong>
    <p>{ready ? msg("m_23f85873f6e1b03d", { value0: chosen.model }) : msg("m_bb47422da76b439f")}</p>
    <button type="button" disabled={!ready || busy || !text} onClick={review}>{busy ? msg("m_f56748ed4dd595bc") : msg("m_d85436516e5bddbf")}</button>
    {answer && <pre className="agent-output">{answer}</pre>}
  </section>;
}

export function GitWorkspace({ project, state, call, onTerminal, tasks = [], onOpenTask }) {
  const [data, setData] = useState(null),
    [selection, setSelection] = useState(null),
    [detail, setDetail] = useState(null),
    [diffView, setDiffView] = useState(null),
    [message, setMessage] = useState(""),
    [newBranch, setNewBranch] = useState(""),
    [showNewBranch, setShowNewBranch] = useState(false),
    [refQuery, setRefQuery] = useState(""),
    [showRefs, setShowRefs] = useState(false),
    [commitQuery, setCommitQuery] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const generation = useRef(0);
  const diffRequest = useRef(0);
  const listRef = useRef(null);
  const refresh = async () => {
    const ticket = ++generation.current;
    const result = await call("git:summary", { projectId: project });
    if (ticket === generation.current) setData(result);
  };
  useEffect(() => {
    setData(null);
    setSelection(null);
    setDetail(null);
    setDiffView(null);
    setMessage("");
    setNewBranch("");
    setShowNewBranch(false);
    setNotice("");
    if (project) refresh();
    return () => {
      generation.current++;
      diffRequest.current++;
    };
  }, [project]);
  const perform = async (action, value) => {
    diffRequest.current++;
    setBusy(true);
    setNotice("");
    try {
      const result = await call("git", { projectId: project, action, value });
      if (result !== null) {
        setNotice(result || "Operation complete.");
        if (action === "commit") setMessage("");
        await refresh();
        setDiffView(null);
      }
    } finally {
      setBusy(false);
    }
  };
  const openFileDiff = async (file, staged) => {
    const ticket = ++diffRequest.current;
    setDiffView({ title: file.path, subtitle: staged ? "Staged diff" : "Workspace diff", text: "Loading diff…" });
    const text = await call("git:file-diff", { projectId: project, path: file.path, staged });
    if (ticket === diffRequest.current)
      setDiffView({ title: file.path, subtitle: staged ? "Staged diff" : "Workspace diff", text: text ?? "Could not read the diff." });
  };
  const openCommitDiff = async (commit, file) => {
    const ticket = ++diffRequest.current;
    const subtitle = commit.shortHash + " · " + commit.subject;
    setDiffView({ title: file.path, subtitle, text: "Loading diff…" });
    const text = await call("git:commit-diff", { projectId: project, hash: commit.hash, path: file.path });
    if (ticket === diffRequest.current) setDiffView({ title: file.path, subtitle, text: text ?? "Could not read the diff." });
  };
  const selectCommit = async (commit) => {
    setDiffView(null);
    if (commit.wip) {
      setSelection({ kind: "wip" });
      return;
    }
    setSelection({ kind: "commit", commit });
    setDetail(null);
    const ticket = ++diffRequest.current;
    const result = await call("git:commit-detail", { projectId: project, hash: commit.hash });
    if (ticket === diffRequest.current) setDetail(result);
  };
  const switchBranch = async (name) => {
    if (!name || name === data.branch) return;
    await perform("switch", name);
  };
  const createBranch = async (event) => {
    event.preventDefault();
    if (!newBranch.trim()) return;
    await perform("branch-create", newBranch.trim());
    setNewBranch("");
    setShowNewBranch(false);
  };
  const remoteNames = useMemo(() => new Set((data?.remoteBranches || []).map((item) => item.name)), [data]);
  // Issue keys in commit messages (ARKE-12) link back to their board card.
  const taskByKey = useMemo(() => new Map(tasks.filter((task) => cardKey(task)).map((task) => [cardKey(task).toUpperCase(), task])), [tasks]);
  const cardsIn = (text) => [...new Set([...String(text || "").matchAll(/\b([A-Za-z][A-Za-z0-9]{0,9}-\d+)\b/g)].map((match) => match[1].toUpperCase()))].map((key) => taskByKey.get(key)).filter(Boolean);
  const graph = useMemo(() => {
    if (!data?.repository) return null;
    const commits = [...(data.files.length && data.head ? [{ hash: "WIP", parents: [data.head], wip: true }] : []), ...(data.graph || [])];
    return layoutGraph(commits);
  }, [data]);
  if (!project) return <p>{msg("m_a04f815d428778f4")}</p>;
  if (!data) return <p role="status">{msg("m_8f154183ed311e04")}</p>;
  if (!data.repository)
    return (
      <section className="empty-state">
        <h2>{msg("m_d0c47d19c0b09308")}</h2>
        <p>{msg("m_9def1a45436539a9")}</p>
        <button onClick={onTerminal}>{msg("m_ad682d684e323644")}</button>
      </section>
    );
  const staged = data.files.filter((f) => f.staged),
    working = data.files.filter((f) => f.status === "??" || f.status[1] !== " "),
    conflicts = data.files.some((f) => f.conflict);
  const current = selection || (data.files.length ? { kind: "wip" } : null);
  const needle = commitQuery.trim().toLocaleLowerCase("tr");
  const refNeedle = refQuery.trim().toLocaleLowerCase("tr");
  const matchRef = (name) => !refNeedle || name.toLocaleLowerCase("tr").includes(refNeedle);
  const jumpTo = (name) => {
    const row = graph.rows.find(({ commit }) => parseRefs(commit.refs || [], remoteNames).some((ref) => ref.name === name));
    if (!row) return;
    listRef.current?.scrollTo({ top: Math.max(0, row.index * rowHeight - 120), behavior: "smooth" });
    setShowRefs(false);
    selectCommit(row.commit);
  };
  const graphWidth = graph.width * laneWidth + 12;
  const fileRows = (files, isStaged) =>
    files.map((file) => (
      <div className="gk-file" key={(isStaged ? "s:" : "w:") + file.path}>
        <button
          type="button"
          className="gk-file-name"
          data-active={diffView?.title === file.path || undefined}
          title={statusName(file.status)}
          onClick={() => openFileDiff(file, isStaged)}
        >
          <b data-status={statusLetter(file.status)}>{statusLetter(file.status)}</b>
          <span>{file.path}</span>
        </button>
        <button
          type="button"
          className="gk-icon"
          disabled={busy || file.conflict}
          aria-label={(isStaged ? msg("m_291b96aa8377185b") : msg("m_68c4e620eb9bef7f")) + file.path}
          onClick={() => perform(isStaged ? "unstage" : "stage", file.path)}
        >
          {isStaged ? <Minus size={14} /> : <Plus size={14} />}
        </button>
      </div>
    ));
  return (
    <section className="git-workspace gk">
      <header className="gk-bar">
        <button type="button" className="gk-icon gk-refs-toggle" aria-label={msg("m_d5761438e16a3d11")} aria-pressed={showRefs} onClick={() => setShowRefs((open) => !open)}>
          <GitBranch size={15} />
        </button>
        <div className="gk-repo">
          <GitBranch size={16} />
          <div>
            <small>{msg("m_582095fbe4c349d0")}</small>
            <strong>{data.remotes[0] || msg("m_00b66d382396951a")}</strong>
          </div>
        </div>
        <div className="gk-branch">
          <select aria-label={msg("m_0f068bfc4587b8b4")} disabled={busy} value={data.branch || ""} onChange={(e) => switchBranch(e.target.value)}>
            {!data.branches.length && <option value={data.branch || ""}>{data.branch || msg("m_b5180223165af358")}</option>}
            {data.branches.map((item) => (
              <option value={item.name} key={item.name} disabled={!!item.worktree}>
                {item.name + (item.worktree ? msg("m_58c008740859a91e") : "")}
              </option>
            ))}
          </select>
          <button type="button" className="gk-icon" aria-label={msg("m_21c20ab5cc03cc6a")} title={msg("m_21c20ab5cc03cc6a")} disabled={busy} onClick={() => setShowNewBranch((open) => !open)}>
            <PlusCircle size={15} />
          </button>
          {showNewBranch && (
            <form className="gk-popover" onSubmit={createBranch}>
              <input autoFocus aria-label={msg("m_c6dc46e28abbe937")} placeholder={msg("m_4c7d6407aeddb4fe")} value={newBranch} onChange={(e) => setNewBranch(e.target.value)} />
              <button className="gk-primary" disabled={busy || !newBranch.trim()}>{msg("m_9104394ee7504509")}</button>
            </form>
          )}
        </div>
        <span className="gk-sync" title={msg("m_edaa570cd92c308f")}>
          {data.ahead === null ? (
            msg("m_d806331338b62fe9")
          ) : (
            <>
              <ArrowUp size={13} />
              {data.ahead}
              <ArrowDown size={13} />
              {data.behind}
            </>
          )}
        </span>
        <span className="gk-spacer" />
        {[
          ["fetch", "Fetch", Cloud],
          ["pull", "Pull", ArrowDown],
          ["push", "Push", ArrowUp],
        ].map(([action, label, Icon]) => (
          <button key={action} type="button" disabled={busy || !data.remotes.length} onClick={() => perform(action)}>
            <Icon size={14} />
            {label}
          </button>
        ))}
        <button type="button" className="gk-icon" aria-label={msg("m_63cd725787a8e21f")} title={msg("m_63cd725787a8e21f")} disabled={busy} onClick={refresh}>
          <RefreshCw size={14} className={busy ? "gk-spin" : ""} />
        </button>
      </header>
      {notice && (
        <div className="gk-notice" role="status">
          <pre>{notice}</pre>
          <button type="button" className="gk-icon" aria-label={msg("m_7b31a9fc4816824b")} onClick={() => setNotice("")}>
            <X size={13} />
          </button>
        </div>
      )}
      <div className="gk-main">
        <aside className="gk-refs" data-open={showRefs || undefined}>
          <label className="gk-search">
            <Search size={13} />
            <input type="search" placeholder={msg("m_96e3cfc6aea4d1ae")} value={refQuery} onChange={(e) => setRefQuery(e.target.value)} />
          </label>
          <section>
            <h3>{msg("m_85c5b21ee82fb0e7")}<span>{data.branches.length}</span>
            </h3>
            {data.branches.some(item => taskBranch(item.name)) && <p className="gk-branch-help">{msg("m_132946f7d7c8d027")}</p>}
            {data.branches.filter((item) => matchRef(item.name)).map((item) => (
              <div key={item.name} className="gk-ref" data-current={item.current || undefined}>
                <button type="button" title={item.worktree ? msg("m_906e729ab17f6226", { value0: (item.worktree) }) : item.subject} onClick={() => jumpTo(item.name)} onDoubleClick={() => !item.worktree && switchBranch(item.name)}>
                  <GitBranch size={13} />
                  <span>{taskBranch(item.name) ? msg("m_77e57ebef6fbc150", { value0: (taskBranch(item.name)) }) : item.name}{taskBranch(item.name) && <small className="gk-branch-detail">{item.name}</small>}</span>
                </button>
                {item.current ? (
                  <b>{msg("m_b5180223165af358")}</b>
                ) : item.worktree ? (
                  <Lock size={12} className="gk-lock" aria-label={msg("m_bafb6736cc75eca9") + item.worktree} title={msg("m_bafb6736cc75eca9") + item.worktree} />
                ) : (
                  <button type="button" className="gk-switch" disabled={busy} onClick={() => switchBranch(item.name)}>{msg("m_be9f1aae096d1247")}</button>
                )}
              </div>
            ))}
          </section>
          <section>
            <h3>{msg("m_5cda570212fddb83")}<span>{data.remoteBranches?.length || 0}</span>
            </h3>
            {(data.remoteBranches || []).filter((item) => matchRef(item.name)).map((item) => (
              <div key={item.name} className="gk-ref">
                <button type="button" title={item.subject} onClick={() => jumpTo(item.name)}>
                  <Cloud size={13} />
                  <span>{item.name}</span>
                </button>
              </div>
            ))}
            {!data.remoteBranches?.length && <p className="gk-empty">{msg("m_09cd3b62be2340fc")}</p>}
          </section>
          <section>
            <h3>{msg("m_e3e3e45c9281f47f")}<span>{data.tags?.length || 0}</span>
            </h3>
            {(data.tags || []).filter((item) => matchRef(item.name)).map((item) => (
              <div key={item.name} className="gk-ref">
                <button type="button" title={item.subject} onClick={() => jumpTo(item.name)}>
                  <Tag size={13} />
                  <span>{item.name}</span>
                </button>
              </div>
            ))}
            {!data.tags?.length && <p className="gk-empty">{msg("m_2247557aafaed211")}</p>}
          </section>
        </aside>
        <div className="gk-center">
          {diffView ? (
            <div className="gk-diff-view">
              <header>
                <button type="button" onClick={() => setDiffView(null)}>
                  <ArrowLeft size={14} />{msg("m_81391c4647f2b517")}</button>
                <div>
                  <strong>{diffView.title}</strong>
                  <small>{diffView.subtitle}</small>
                </div>
              </header>
              <DiffText text={diffView.text} />
              <LocalDiffReview project={project} state={state} call={call} text={diffView.text} />
            </div>
          ) : (
            <>
              <div className="gk-columns" style={{ "--graph": graphWidth + "px" }}>
                <span>{msg("m_c14c032688535662")}</span>
                <span>{msg("m_87aff7711fbd3465")}</span>
                <label className="gk-search inline">
                  <Search size={13} />
                  <input type="search" placeholder={msg("m_7de8df8aaa1c0833")} value={commitQuery} onChange={(e) => setCommitQuery(e.target.value)} />
                </label>
                <span>{msg("m_9d56e01004177ee1")}</span>
                <span>{msg("m_6ff8021ebc213315")}</span>
                <span>{msg("m_eba1d49220714f76")}</span>
              </div>
              <div className="gk-list" ref={listRef} role="list" aria-label={msg("m_1fd5229d2b1dbb2a")}>
                <div className="gk-canvas" style={{ height: graph.rows.length * rowHeight, "--graph": graphWidth + "px" }}>
                  <svg className="gk-graph" width={graphWidth} height={graph.rows.length * rowHeight} aria-hidden="true">
                    {graph.edges.map((edge, i) => (
                      <path
                        key={i}
                        d={edgePath(edge, { rowHeight, laneWidth, total: graph.rows.length })}
                        stroke={laneColor(edge.merge && edge.to ? edge.to.lane : edge.from.lane)}
                        strokeDasharray={edge.from.commit.wip ? "3 3" : undefined}
                      />
                    ))}
                    {graph.rows.map(({ commit, lane, index }) => (
                      <circle
                        key={commit.hash}
                        cx={lane * laneWidth + laneWidth / 2}
                        cy={index * rowHeight + rowHeight / 2}
                        r={commit.wip ? 5 : commit.hash === data.head ? 6 : (commit.parents || []).length > 1 ? 4 : 5}
                        data-wip={commit.wip || undefined}
                        data-head={commit.hash === data.head || undefined}
                        style={{ "--lane": laneColor(lane) }}
                      />
                    ))}
                  </svg>
                  {graph.rows.map(({ commit, lane }) => {
                    const refs = commit.wip ? [] : parseRefs(commit.refs || [], remoteNames);
                    const dim = needle && !commit.wip && !(commit.subject + " " + commit.author + " " + commit.shortHash).toLocaleLowerCase("tr").includes(needle);
                    const active = current?.kind === "wip" ? commit.wip : current?.commit?.hash === commit.hash;
                    return (
                      <button
                        type="button"
                        role="listitem"
                        key={commit.hash}
                        className="gk-row"
                        data-active={active || undefined}
                        data-dim={dim || undefined}
                        style={{ "--lane": laneColor(lane) }}
                        onClick={() => selectCommit(commit)}
                      >
                        <span className="gk-row-refs">
                          {refs.slice(0, 2).map((ref) => (
                            <i key={ref.kind + ref.name} data-kind={ref.kind} data-head={ref.head || undefined}>
                              {ref.kind === "remote" ? <Cloud size={10} /> : ref.kind === "tag" ? <Tag size={10} /> : <GitBranch size={10} />}
                              {ref.name}
                            </i>
                          ))}
                          {refs.length > 2 && <i data-kind="more">+{refs.length - 2}</i>}
                        </span>
                        <span className="gk-row-graph" />
                        <span className="gk-row-subject">
                          {commit.wip ? (
                            <em>{msg("m_998b953787a31d67") + data.files.length + msg("m_e5a6a6c0e15a6210")}</em>
                          ) : (
                            <>
                              {(commit.parents || []).length > 1 && <GitMerge size={12} />}
                              {onOpenTask &&
                                cardsIn(commit.subject).map((task) => (
                                  <span
                                    key={task.id}
                                    role="link"
                                    tabIndex={0}
                                    className="gk-card-link"
                                    data-status={task.status}
                                    title={msg("m_c9a56b5b0cba8f40") + task.title}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenTask(task.id);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.stopPropagation();
                                        onOpenTask(task.id);
                                      }
                                    }}
                                  >
                                    {cardKey(task)}
                                  </span>
                                ))}
                              {commit.subject || msg("m_5c099e44e8897c1a")}
                            </>
                          )}
                        </span>
                        <span className="gk-row-author">
                          {!commit.wip && (
                            <>
                              <Avatar name={commit.author} />
                              <span>{commit.author}</span>
                            </>
                          )}
                        </span>
                        <span className="gk-row-date">{commit.wip ? "" : when(commit.date)}</span>
                        <code className="gk-row-sha">{commit.wip ? "" : commit.shortHash}</code>
                      </button>
                    );
                  })}
                </div>
                {!graph.rows.length && <p className="gk-empty">{msg("m_0942d1865ea78aa5")}</p>}
              </div>
            </>
          )}
        </div>
        <aside className="gk-side">
          {current?.kind === "wip" ? (
            <>
              <header className="gk-side-head">
                <strong>{msg("m_5321550f56c9a3c4")}</strong>
                <small>{data.files.length + msg("m_0ee91f98bcfb770b") + (data.branch || msg("m_b5180223165af358"))}</small>
              </header>
              {conflicts && (
                <p className="gk-alert" role="alert">{msg("m_705ed6d239942380")}</p>
              )}
              <section className="gk-files">
                <h3>{msg("m_91ccf768c5727c4c")}<span>{working.length}</span>
                  <button type="button" disabled={busy || !working.length} onClick={() => perform("stage-all")}>{msg("m_89a9ca2d6fa62f41")}</button>
                </h3>
                {fileRows(working, false)}
                {!working.length && <p className="gk-empty">{msg("m_76cdc0fc86d15502")}</p>}
              </section>
              <section className="gk-files">
                <h3>{msg("m_9bb2171e970e47b8")}<span>{staged.length}</span>
                  <button type="button" disabled={busy || !staged.length} onClick={() => perform("unstage-all")}>{msg("m_6070ead56070698f")}</button>
                </h3>
                {fileRows(staged, true)}
                {!staged.length && <p className="gk-empty">{msg("m_877759559efcc314")}</p>}
              </section>
              <form
                className="gk-commit"
                onSubmit={(e) => {
                  e.preventDefault();
                  perform("commit", message);
                }}
              >
                <textarea aria-label={msg("m_11c0b60765a47101")} rows={4} value={message} placeholder={msg("m_11c0b60765a47101")} onChange={(e) => setMessage(e.target.value)} required />
                <button className="gk-primary" disabled={busy || !message.trim() || !staged.length || conflicts}>
                  {busy ? msg("m_de3958b10b289ea9") : staged.length ? staged.length + msg("m_642c4afb96ba5bb8") : msg("m_fee8c87ad9aea22e")}
                </button>
                <small>{msg("m_4acb273992799e7c")}</small>
              </form>
            </>
          ) : current?.kind === "commit" ? (
            <>
              <header className="gk-side-head">
                <strong className="gk-commit-subject">{current.commit.subject}</strong>
                <small>
                  <Avatar name={current.commit.author} /> {current.commit.author} ·{" "}
                  {new Date(current.commit.date).toLocaleString("en-US")}
                </small>
              </header>
              <dl className="gk-meta">
                <dt>{msg("m_82a9c46ffa478994")}</dt>
                <dd>
                  <code>{current.commit.hash}</code>
                </dd>
                <dt>{msg("m_ffad00d0899c34d5")}</dt>
                <dd>
                  {(current.commit.parents || []).map((hash) => (
                    <code key={hash}>{hash.slice(0, 7)}</code>
                  ))}
                </dd>
                {(current.commit.refs || []).length > 0 && (
                  <>
                    <dt>{msg("m_d457637e75b3ddc5")}</dt>
                    <dd>{current.commit.refs.join(" · ")}</dd>
                  </>
                )}
              </dl>
              {detail?.hash === current.commit.hash ? (
                <>
                  {detail.body && detail.body !== current.commit.subject && <p className="gk-body">{detail.body}</p>}
                  <section className="gk-files">
                    <h3>{msg("m_8d9405f90cda8a35")}<span>{detail.files.length}</span>
                    </h3>
                    {detail.files.map((file) => (
                      <div className="gk-file" key={file.path}>
                        <button
                          type="button"
                          className="gk-file-name"
                          data-active={diffView?.title === file.path || undefined}
                          onClick={() => openCommitDiff(current.commit, file)}
                        >
                          <b data-status={file.status}>{file.status}</b>
                          <span>{file.path}</span>
                        </button>
                      </div>
                    ))}
                    {!detail.files.length && <p className="gk-empty">{msg("m_569e55c3046f2853")}</p>}
                  </section>
                </>
              ) : (
                <p className="gk-empty">{msg("m_1187ee5ebeae6d77")}</p>
              )}
            </>
          ) : (
            <p className="gk-empty gk-placeholder">{msg("m_34515635aed9f80b")}</p>
          )}
        </aside>
      </div>
    </section>
  );
}
