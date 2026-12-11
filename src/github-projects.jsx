import { msg } from './i18n.mjs';
import React, { useEffect, useState } from "react";
import { BadgeCheck, BookOpen, ExternalLink, Github, LockKeyhole, RefreshCw, Search } from "lucide-react";
import { GithubOrganizationAccess } from "./github-organization-access.jsx";

export function GithubProjects({ call, refresh, projects, selected, setMobile, children }) {
  const [account, setAccount] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [owner, setOwner] = useState(null);
  const [search, setSearch] = useState("");
  const [visibleRepositories, setVisibleRepositories] = useState(24);
  const [team, setTeam] = useState(null);
  const [member, setMember] = useState("");
  const [role, setRole] = useState("pull");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const project = selected && projects.find(item => item.id === selected);
  const request = (action, args = {}) => call("github:account", { action, ...args });
  useEffect(() => {
    setTeam(null);
    if (selected) return;
    let mounted = true;
    request("status").then(async data => {
      if (!mounted || !data) return;
      setAccount(data);
      if (data.connected && data.loginState !== "waiting") {
        const next = await request("catalog");
        if (mounted && next) setCatalog(next);
      }
    });
    return () => { mounted = false; };
  }, [selected]);
  const waiting = account?.loginState === "waiting";
  const checkingTeam = account?.team?.state === "checking" || (account?.connected && account?.team?.state === "idle");
  const connected = account?.connected === true;
  useEffect(() => {
    if (selected || !connected || waiting || checkingTeam) return;
    let mounted = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      const next = await call("github:account", { action: "status" }, true);
      if (mounted && next) setAccount(next);
    }, 12000);
    return () => { mounted = false; clearInterval(timer); };
  }, [selected, connected, waiting, checkingTeam]);
  useEffect(() => {
    if (selected || (!waiting && !checkingTeam)) return;
    let mounted = true;
    let timer;
    const poll = async () => {
      const next = await call("github:account", { action: "status" }, true);
      if (!mounted) return;
      if (!next || next.loginState === "waiting" || next.team?.state === "checking" ||
          (next.connected && next.team?.state === "idle")) {
        if (mounted && next) setAccount(next);
        timer = setTimeout(poll, 1200);
        return;
      }
      if (next.loginState === "verified" || next.team?.state === "ready") {
        const catalog = await request("catalog");
        if (mounted && catalog) { setCatalog(catalog); setOwner(null); setSearch(""); }
      }
      if (mounted && next.team?.state === "ready") await refresh?.();
      if (mounted) setAccount(next);
    };
    timer = setTimeout(poll, 1200);
    return () => { mounted = false; clearTimeout(timer); };
  }, [selected, waiting, checkingTeam]);
  const run = async (action, args = {}, ok) => {
    setBusy(true);
    setNotice("");
    try {
      const result = await request(action, args);
      if (result) await ok?.(result);
    } finally { setBusy(false); }
  };
  const load = result => setCatalog(result);
  const forProject = (action, args = {}, ok) => run(action, { projectId: selected, ...args }, ok);
  const reloadTeam = () => request("team", { projectId: selected }).then(setTeam);
  const changeTeam = (action, args) => forProject(action, args, async () => { setMember(""); await reloadTeam(); });

  if (selected) {
    if (!project) return null;
    return <article className="svc-card">
      <h3>{msg("m_3d18f18bcea799f0")}</h3>
      <label><input type="checkbox" checked={project.mobileAccess !== false}
        onChange={event => setMobile(project.id, event.target.checked)} />{msg("m_557d0cb271175147")}</label>
      {project.github ? <>
        <p>{project.github.name}{project.github.visibility && " · "}{project.github.visibility}</p>
        <label><input type="checkbox" checked={project.github.sync} disabled={busy}
          onChange={event => forProject("setSync", { enabled: event.target.checked }, refresh)} />{msg("m_9de3dd2bbc374d9f")}</label>
        <div className="svc-form-actions">
          {project.github.visibility && project.github.visibility !== "private" && <button disabled={busy} onClick={() => {
            if (window.confirm("Make this GitHub repository private? Organization policies apply.")) forProject("makePrivate", {}, refresh);
          }}>{msg("m_5cb23c9e0f2c09dc")}</button>}
          <button disabled={busy || !project.github.sync} onClick={() => forProject("sync", {}, () => setNotice("GitHub branches updated."))}>{msg("m_d5caa26825105d53")}</button>
          <button disabled={busy} onClick={() => forProject("team", {}, setTeam)}>{msg("m_44899b224643e82e")}</button>
          <button disabled={busy} onClick={() => forProject("unlink", {}, async () => { setTeam(null); await refresh(); })}>{msg("m_f1177ae7a37f51b9")}</button>
        </div>
        {team && <div>
          <p>{msg("m_0c463cf91314137e")}</p>
          {team.members.map(item => <div className="domain-row" key={item.login}>
            <span>{item.login} · {item.role}</span>
            {!["admin", "owner"].includes(item.role) && <button disabled={busy} onClick={() => {
              if (window.confirm("Remove " + item.login + "'s direct repository access?")) changeTeam("remove", { login: item.login });
            }}>{msg("m_04549d059fdb3d03")}</button>}
          </div>)}
          {team.invitations.map(item => <div className="domain-row" key={item.id}>
            <span>{item.login || item.id}{msg("m_087ce6b99c2c11a7")}</span>
            <button disabled={busy} onClick={() => changeTeam("cancelInvite", { inviteId: item.id })}>{msg("m_679780d97016bd40")}</button>
          </div>)}
          <form className="svc-form" onSubmit={event => { event.preventDefault(); changeTeam("invite", { login: member.trim(), role: team.organization ? role : "push" }); }}>
            <label>{msg("m_01a0ab6ed6dc3eca")}<input required value={member} onChange={event => setMember(event.target.value)} /></label>
            {team.organization && <label>{msg("m_6654c989610441c5")}<select value={role} onChange={event => setRole(event.target.value)}>
              <option value="pull">{msg("m_4afe6f98a42d34b5")}</option><option value="push">{msg("m_7764ccad1aa1b3e4")}</option>
            </select></label>}
            <button disabled={busy}>{msg("m_d6433921ff92887c")}</button>
          </form>
        </div>}
      </> : <button disabled={busy} onClick={() => forProject("link", {}, refresh)}>{msg("m_642faf59410e09bb")}</button>}
      {notice && <p role="status">{notice}</p>}
    </article>;
  }

  const signIn = (source = "connect") => run(source, {}, next => { setAccount(next); setCatalog(null); setOwner(null); setSearch(""); setVisibleRepositories(24); });
  const owners = catalog ? [...new Set([catalog.login, ...catalog.organizations, ...catalog.repositories.map(repo => repo.owner)])].filter(Boolean) : [];
  const selectedOwner = owner ?? (owners.find(name => name.toLowerCase() === "arke-labs") || "");
  const repositories = (catalog?.repositories || [])
    .filter(repo => (!selectedOwner || repo.owner === selectedOwner) && repo.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(Boolean(b.projectId)) - Number(Boolean(a.projectId)) || a.name.localeCompare(b.name));
  return <div className="github-account-layout">
    <article className="svc-card github-account-card">
      <header className="svc-head">
        <span className="svc-icon github-mark"><Github size={22} aria-hidden="true" /></span>
        <div className="svc-title">
          <strong>{msg("m_9cd6624ad1abbe30")}</strong>
          {account?.connected ? <small>@{account.login}</small> : <small>{msg("m_6893abd170bd0ec8")}</small>}
        </div>
        {account?.connected && <span className="svc-status ok"><BadgeCheck size={14} aria-hidden="true" />{msg("m_e0f7003253f00941")}</span>}
      </header>
      {waiting ? <div role="status" className="github-actions">
        <span>{msg("m_fe9b9f90047eb633")}</span>
        <button onClick={() => run("cancelLogin", {}, setAccount)}>{msg("m_39a8d28c1c6b8f0c")}</button>
      </div> : !account?.connected && <button type="button" className="primary github-connect" disabled={busy} onClick={() => signIn()}>
        <ExternalLink size={15} aria-hidden="true" />{msg("m_ffdcd071b214bf94")}
      </button>}
      {account?.loginError && <p role="alert">{account.loginError}</p>}
      {account?.connected && <div className="github-team-status">
        {checkingTeam && <span role="status">{msg("m_ab30ef12bd978b76")}</span>}
        {account.team?.state === "ready" && <span role="status"><BadgeCheck size={14} aria-hidden="true" />{msg("m_b161030e072508a9")}</span>}
        {account.team?.state === "unavailable" && <span role="status">{msg("m_e45a3e3818976471")}</span>}
        {account.team?.state === "error" && <span role="alert">{account.team.message}</span>}
        {["unavailable", "error", "ready"].includes(account.team?.state) && <button className="svc-icon-button" type="button" aria-label={msg("m_25232142ca1b66f3")} title={msg("m_25232142ca1b66f3")} disabled={busy} onClick={() => run("teamSync", {}, async team => {
          setAccount(previous => ({ ...previous, team }));
          if (team.state === "ready") {
            await refresh?.();
            const next = await request("catalog");
            if (next) load(next);
          }
        })}><RefreshCw size={14} aria-hidden="true" /></button>}
      </div>}
      {account?.connected && !waiting && <GithubOrganizationAccess key={account.login} call={call} connectCli={() => signIn("connectCli")} />}
      {!waiting && <details className="github-member-panel">
        <summary>{account?.connected ? msg("m_65f2e19977c01c9d") : msg("m_a3b55c0a14928a9a")}</summary>
        <div className="github-actions">
          {account?.connected ? <>
            <button disabled={busy} onClick={() => signIn()}>{msg("m_0dabc6f3c1302200")}</button>
            <button disabled={busy} onClick={() => run("disconnect", {}, async result => { setAccount(result); setCatalog(null); setOwner(null); setSearch(""); await refresh?.(); })}>{msg("m_2ce96a5c905b5d0a")}</button>
          </> : <button disabled={busy} onClick={() => signIn("connectCli")}>{msg("m_013974c37b4348a8")}</button>}
        </div>
      </details>}
      {children && <div className="github-member-panel">{children}</div>}
    </article>
    {account?.connected && !waiting && <section className="svc-card github-repository-card">
      <header className="svc-head">
        <span className="svc-icon github-mark"><BookOpen size={18} aria-hidden="true" /></span>
        <div className="svc-title"><strong>{msg("m_5a50429517cc8cab")}</strong>{catalog && <small>{repositories.length}{msg("m_1a3c3bbb4ea2a50d")}</small>}</div>
        <button className="svc-icon-button" type="button" title={msg("m_8ebf9b68131788b6")} aria-label={msg("m_8ebf9b68131788b6")} disabled={busy} onClick={() => run("catalog", {}, load)}><RefreshCw size={16} aria-hidden="true" /></button>
      </header>
      {catalog && <>
        <div className="github-filters">
          <label>{msg("m_1060a43f0f062bc2")}<select value={selectedOwner} onChange={event => { setOwner(event.target.value); setVisibleRepositories(24); }}>
            <option value="">{msg("m_6d3fa3fdb177886c")}</option>
            {owners.map(name => <option key={name}>{name}</option>)}
          </select></label>
          <label><Search size={14} aria-hidden="true" />{msg("m_5bafafe50ff999a1")}<input type="search" value={search} onChange={event => { setSearch(event.target.value); setVisibleRepositories(24); }} /></label>
        </div>
        <div className="github-repositories">
          {!repositories.length && <p>{msg("m_92551e4c374ece12")}</p>}
          {repositories.slice(0, visibleRepositories).map(repo => <div className="github-repository-row" key={repo.id}>
            {repo.visibility === "private" ? <LockKeyhole size={15} aria-hidden="true" /> : <BookOpen size={15} aria-hidden="true" />}
            <div className="github-repository-name">
              <strong title={repo.name}>{repo.name.split("/").at(-1)}</strong>
              <small>{repo.owner}</small>
            </div>
            {repo.projectId ? <span className="svc-status ok">{msg("m_fb8d508c1376db4a")}</span>
              : <button disabled={busy} onClick={() => run("import", { repo: repo.name }, async () => {
                await refresh();
                const next = await request("catalog");
                if (next) load(next);
              })}>{msg("m_a81d8893eea7a492")}</button>}
          </div>)}
          {repositories.length > visibleRepositories && <button className="github-more-repositories" type="button" onClick={() => setVisibleRepositories(count => count + 24)}>{msg("m_65be5b7392c44cd1")}</button>}
        </div>
      </>}
    </section>}
  </div>;
}
