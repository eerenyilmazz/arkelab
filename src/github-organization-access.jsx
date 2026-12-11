import { msg } from './i18n.mjs';
import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";

export function GithubOrganizationAccess({ call, connectCli }) {
  const [directory, setDirectory] = useState(null);
  const [repo, setRepo] = useState("");
  const [login, setLogin] = useState("");
  const [access, setAccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const request = async (action, values, receive) => {
    setBusy(true);
    try {
      const result = await call("github:account", { action, ...values });
      if (result) receive(result);
    } finally { setBusy(false); }
  };
  const selection = { repo, login };
  const inspect = () => request("organizationRepositoryAccess", selection, setAccess);
  const change = permission => {
    if (permission === "remove" && !window.confirm("Remove " + login + "'s direct access to the " + repo + " repository?")) return;
    request("changeOrganizationRepositoryAccess", { ...selection, permission }, result => {
      setAccess({ ...result, removed: permission === "remove" });
    });
  };
  const canInspect = !!repo && !!login && !busy;
  return <details className="github-member-panel">
    <summary><ShieldCheck size={15} aria-hidden="true" />{msg("m_b4938a4d714d5973")}</summary>
    <div className="github-member-content">
      {!directory ? <>
        <p>{msg("m_569f3a56a0680c8c")}</p>
        <div className="github-actions">
          <button disabled={busy} onClick={() => request("organizationDirectory", {}, setDirectory)}>{msg("m_4c0a584200f633df")}</button>
          <button disabled={busy} onClick={connectCli}>{msg("m_378ac8d00e126208")}</button>
        </div>
      </> : <>
        <div className="github-filters">
          <label>{msg("m_1f67bd62d36bb60a")}<select value={login} disabled={busy} onChange={event => { setLogin(event.target.value); setAccess(null); }}>
            <option value="">{msg("m_b3c4d2e98e92593a")}</option>
            {directory.members.map(member => <option key={member.id} value={member.login}>{member.login}</option>)}
          </select></label>
          <label>{msg("m_0fae9f820e186f45")}<select value={repo} disabled={busy} onChange={event => { setRepo(event.target.value); setAccess(null); }}>
            <option value="">{msg("m_09c485a41fd93889")}</option>
            {directory.repositories.map(repository => <option key={repository.id} value={repository.name}>{repository.name}</option>)}
          </select></label>
        </div>
        <div className="github-actions">
          <button disabled={!canInspect} onClick={inspect}>{msg("m_903138bdc8efff59")}</button>
          {access?.editable && <>
            <button disabled={!canInspect} onClick={() => change("pull")}>{msg("m_626ad181407b6b4a")}</button>
            <button disabled={!canInspect} onClick={() => change("push")}>{msg("m_83c9f12fb5381db1")}</button>
            <button disabled={!canInspect} onClick={() => change("remove")}>{msg("m_04549d059fdb3d03")}</button>
          </>}
        </div>
        {access && <p role="status">{msg("m_bcbe2ddaa5a54c46")}<strong>{access.role || access.permission}</strong></p>}
        {access?.removed && access.permission !== "none" && <>
          <p>{msg("m_88c5b923fe48bd4a")}</p>
          <button onClick={() => request("organizationAccessSettings", {})}>{msg("m_b8c2ecac712fc1ec")}</button>
        </>}
      </>}
    </div>
  </details>;
}
