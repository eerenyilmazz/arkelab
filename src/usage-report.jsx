import { msg, locale } from "./i18n.mjs";
import React, { useState } from "react";
import { usageCost, summarizeCosts } from "./usage-cost.mjs";
const money = (n) =>
  new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: n > 0 && n < 0.01 ? 4 : 2,
  }).format(n);
const range = (c) =>
  Math.abs(c.max - c.min) < 0.0000001
    ? money(c.min)
    : money(c.min) + " – " + money(c.max);
export function UsageReport({ state, project, call }) {
  const [scope, setScope] = useState("project"),
    [provider, setProvider] = useState("");
  const rows = (state.usage || []).filter(
    (e) =>
      (scope === "all" || e.projectId === project) &&
      (!provider || e.provider === provider),
  );
  const summary = summarizeCosts(rows),
    sessions = [...state.sessions, ...(state.agentSessions || [])].filter(
      (s) =>
        s.provider !== "shell" &&
        (scope === "all" || s.projectId === project) &&
        (!provider || s.provider === provider) &&
        !(state.usage || []).some((e) => e.sessionId === s.id),
    );
  const groups = Object.values(
    rows.reduce((groups, row) => {
      const key = row.sessionId || row.source + ":" + row.eventId;
      const group = (groups[key] ||= {
        key,
        provider: row.provider,
        model: row.model,
        projectId: row.projectId,
        rows: [],
        at: row.at,
      });
      group.rows.push(row);
      if (row.at > group.at) group.at = row.at;
      return groups;
    }, {}),
  ).sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  return (
    <section className="usage-report">
      <h2>{msg("m_051b8157352650be")}</h2>
      <p>{msg("m_ed066719286e4f27")}</p>
      <div className="service-form">
        <label>
          {msg("m_9d119cdc2fadd244")}
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="project">{msg("m_72c33037a94b6393")}</option>
            <option value="all">{msg("m_c73403a7995a8ce1")}</option>
          </select>
        </label>
        <label>
          {msg("m_c47c939160e27155")}
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="">{msg("m_f43a65ad826800a3")}</option>
            {[
              ...new Set(
                [
                  ...(state.usage || []).map((e) => e.provider),
                  ...state.sessions.map((s) => s.provider),
                ].filter((p) => p && p !== "shell"),
              ),
            ].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="spend-total">
        <div>
          <span>{msg("m_37cfb3e832c35342")}</span>
          <strong>
            {summary.known ? range(summary) : msg("m_d779b3a256fc3830")}
          </strong>
          <small>
            {summary.known}
            {msg("m_c0c725a93ed491a1")}
            {summary.unknown + sessions.length}
            {msg("m_35200f76739f9e4d")}
          </small>
        </div>
        <p>
          {msg("m_40b3d237f5319ef9")}
          <strong>{msg("m_df1b19b52d0b1909")}</strong>
        </p>
      </div>
      {!rows.length && !sessions.length && (
        <div className="empty-state">
          <h3>{msg("m_714d4842d1d7da7a")}</h3>
          <p>{msg("m_86bb983cef7fb2db")}</p>
        </div>
      )}
      <h3>{msg("m_1cfcb0e0c3462e6e")}</h3>
      <div className="spend-list">
        {groups.map((group) => {
          const cost = summarizeCosts(group.rows);
          return (
            <article className="domain-row" key={group.key}>
              <div>
                <strong>
                  {group.provider} · {group.model || msg("m_f11add60f88047c0")}
                </strong>
                <small>
                  {state.projects.find((p) => p.id === group.projectId)?.name ||
                    msg("m_7b321d627cb15a81")}{" "}
                  ·{" "}
                  {group.at
                    ? new Date(group.at).toLocaleString(locale)
                    : msg("m_8a0147285efb5bf1")}
                </small>
                <details>
                  <summary>{msg("m_5862ad23c8971fc5")}</summary>
                  {group.rows.map((row, i) => {
                    const c = usageCost(row);
                    return (
                      <div key={i}>
                        <p>
                          {row.input ?? "—"}
                          {msg("m_2a3b704469edf1fd")}
                          {row.output ?? "—"}
                          {msg("m_ede79947e1f8a181")}
                          {row.cachedInput ?? msg("m_be41c575efb506f8")}
                          {msg("m_74591d3d8dcb1c92")}
                          {row.cacheWriteInput ?? msg("m_be41c575efb506f8")}
                        </p>
                        <p>
                          {row.counterKind === "thread-cumulative"
                            ? msg("m_e780e820a6caa927")
                            : ""}{" "}
                          {c.known ? c.assumption : c.reason}
                        </p>
                        {c.known && (
                          <a
                            href={c.source}
                            onClick={(event) => {
                              event.preventDefault();
                              call("pricing:open", {
                                provider:
                                  row.provider === "codex"
                                    ? "openai"
                                    : "claude",
                              });
                            }}
                          >
                            {msg("m_3e5ffa0ad435fbcd")}
                            {c.checkedAt}
                          </a>
                        )}
                      </div>
                    );
                  })}
                </details>
              </div>
              <div className="spend-amount">
                <strong>
                  {cost.known ? range(cost) : msg("m_1c5b653893e89d57")}
                </strong>
                <small>
                  {cost.unknown
                    ? msg("m_a91fa1868150ccb4")
                    : msg("m_2324bfcd78b83bdc")}
                </small>
              </div>
            </article>
          );
        })}
        {sessions.map((s) => (
          <article className="domain-row" key={s.id}>
            <div>
              <strong>
                {s.provider} · {s.name || msg("m_63785f99905e09d2")}
              </strong>
              <small>{msg("m_18ae37c8bdc1c206")}</small>
            </div>
            <strong>{msg("m_1c5b653893e89d57")}</strong>
          </article>
        ))}
      </div>
      <details className="workflow-details">
        <summary>{msg("m_778bcda778f0dc4f")}</summary>
        <p>{msg("m_ae3af8035cd86525")}</p>
        <p>{msg("m_1c0695f5c9ac94c7")}</p>
      </details>
    </section>
  );
}
