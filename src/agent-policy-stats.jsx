import { msg } from "./i18n.mjs";
import React, { useEffect, useState } from "react";

// Allow / ask / deny counts from the project's agent tool policy audit log (ADR-006).
export function AgentPolicyStats({ project, call }) {
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let live = true;
    setStats(null);
    if (project)
      call("agent-policy:stats", { projectId: project }, true).then((result) => {
        if (live) setStats(result || null);
      });
    return () => {
      live = false;
    };
  }, [project]);
  if (!stats) return null;
  return (
    <section className="agent-policy-stats">
      <h3>{msg("m_6c2d39b16550b32c")}</h3>
      {!stats.enabled && !stats.total ? (
        <p className="quiet-empty">{msg("m_3a8c58d423f0331c")}</p>
      ) : (
        <>
          <p>
            {stats.enabled ? (stats.installed ? msg("m_8f43f880a83e3074") : msg("m_1ec9849ca9502b9d")) : msg("m_cc6d6d08413de439")}
          </p>
          <ul className="agent-policy-counts">
            <li><strong>{stats.allow}</strong>{msg("m_f03ea87fed05c97a")}</li>
            <li><strong>{stats.ask}</strong>{msg("m_bccb70fbecb00363")}</li>
            <li><strong>{stats.deny}</strong>{msg("m_77cee8aaea30b8c8")}</li>
          </ul>
          {!stats.valid && <p className="error">{msg("m_74d03b83afc250a9")}</p>}
        </>
      )}
    </section>
  );
}
