import { msg } from './i18n.mjs';
import React, { useState } from "react";
export function CatalogProposal({ proposal: p, call, update }) {
  const [draft, setDraft] = useState(null),
    [conflict, setConflict] = useState(false);
  return (
    <article className="proposal">
      <h3>
        {p.item.name} · {p.item.version || p.type}
      </h3>
      <p>
        {p.type} ·{" "}
        {p.conflict ? msg("m_3bc1ca2029b14013") : msg("m_9c2687dad08c5aab")}
        {p.pinned ? msg("m_88e7ca98dc8c8305") : ""}
      </p>
      <div className="compare">
        <div>
          <strong>{msg("m_f63564ddf32b76a5")}</strong>
          <pre>{JSON.stringify(p.local, null, 2) || msg("m_e0d9a7decf57df93")}</pre>
        </div>
        <div>
          <strong>{msg("m_e922759841a063b3")}</strong>
          <pre>{JSON.stringify(p.item, null, 2)}</pre>
        </div>
      </div>
      {p.immutableConflict && (
        <p role="alert">{msg("m_a70f87284ecc9058")}</p>
      )}
      {p.type === "packages" && p.local && (
        <>
          <button
            onClick={async () => {
              const plan = await call("catalog:merge-plan", { id: p.id });
              if (plan) {
                setDraft(plan.merged);
                setConflict(plan.conflict);
              }
            }}
          >{msg("m_47d0b4621445593e")}</button>
          {draft !== null && (
            <>
              <p>
                {conflict
                  ? msg("m_06e38e1f518498da")
                  : msg("m_ce9bc1eb3d728425")}{" "}{msg("m_4efe0a51397b4799")}</p>
              <label className="agent-question">{msg("m_ff7255dac1a635d3")}<textarea
                  className="merge-editor"
                  value={draft}
                  maxLength={60000}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </label>
            </>
          )}
        </>
      )}
      <div className="actions">
        <button
          disabled={p.immutableConflict}
          onClick={() =>
            update("catalog:accept", {
              id: p.id,
              ...(draft !== null
                ? { resolution: { mode: "manual", content: draft } }
                : {}),
            })
          }
        >
          {draft !== null
            ? msg("m_5277d833f11362fe")
            : msg("m_19358e5419ad220c")}
        </button>
        <button onClick={() => update("catalog:defer", { id: p.id })}>{msg("m_eba0944672d969ea")}</button>
      </div>
    </article>
  );
}
