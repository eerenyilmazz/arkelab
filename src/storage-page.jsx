import { msg, locale } from './i18n.mjs';
import React, { useState } from "react";
export function StoragePage({ state, call, update }) {
  const saved = state.preferences?.retention;
  const [days, setDays] = useState(saved?.days || 30),
    [types, setTypes] = useState(saved?.types || ["logs", "cache"]),
    [enabled, setEnabled] = useState(!!saved?.enabled),
    [plan, setPlan] = useState(null);
  const labels = {
    logs: "Raw service / agent logs",
    cache: "Search indexes",
    usage: "Usage measurements",
    runs: "Recipe / check / model run history",
    sessions: "Ended session records",
    approvals: "Resolved approvals",
    recovery: "Completed file rollback records",
    workflows: "Finished workflow history",
  };
  return (
    <section className="domain-page">
      <h2>{msg("m_103e87ccfd981af0")}</h2>
      <p>{msg("m_7b5ed295ae282179")}</p>
      {state.retentionError && (
        <p role="alert">{msg("m_5853cdceba62a8eb")}{state.retentionError.message}
        </p>
      )}
      <form
        className="stack-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setPlan(await call("storage:plan", { days, types }));
        }}
      >
        <label>{msg("m_ff4f0e593305ecfb")}<input
            aria-label={msg("m_580a2305f952b25f")}
            type="number"
            min="1"
            max="3650"
            required
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setPlan(null);
            }}
          />
        </label>
        {Object.entries(labels).map(([type, label]) => (
          <label className="checkbox-row" key={type}>
            <input
              type="checkbox"
              checked={types.includes(type)}
              onChange={(e) => {
                setTypes((old) =>
                  e.target.checked
                    ? [...old, type]
                    : old.filter((t) => t !== type),
                );
                setPlan(null);
              }}
            />
            {label}
          </label>
        ))}
        <button disabled={!types.length}>{msg("m_3b90f98f1ba4ab08")}</button>
      </form>
      {plan && (
        <section className="files-plan">
          <h3>{msg("m_514b67bb36a4a0b2")}</h3>
          <p>
            {plan.records.length}{msg("m_31df3b6387636e67")}{plan.files.length}{msg("m_626975926d5de551")}{" "}
            {(plan.bytes / 1024).toLocaleString(locale, {
              maximumFractionDigits: 0,
            })}{" "}{msg("m_ac82330de51d63f8")}</p>
          <details>
            <summary>{msg("m_6e1ef1a63951f123")}</summary>
            {plan.records.map((r, i) => (
              <p key={i}>
                {r.collection} · {r.key}
              </p>
            ))}
            {plan.files.map((f) => (
              <p key={f.path}>{f.path}</p>
            ))}
          </details>
          <button
            disabled={!plan.records.length && !plan.files.length}
            onClick={async () => {
              if (
                await update("storage:apply", { id: plan.id, hash: plan.hash })
              )
                setPlan(null);
            }}
          >{msg("m_31d3958e64b87918")}</button>
        </section>
      )}
      <h2>{msg("m_a4055e9dd03ab27f")}</h2>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />{msg("m_264bbb7287eb6207")}</label>
      <p>{msg("m_7f2168016dbcc62d")}</p>
      <button
        disabled={!types.length}
        onClick={() => update("storage:retention", { enabled, days, types })}
      >{msg("m_e54f3dbe347c7e3a")}</button>
      <h3>{msg("m_7a036b01b8e2d9d7")}</h3>
      {state.storageHistory
        ?.slice()
        .reverse()
        .map((r) => (
          <p key={r.id}>
            {new Date(r.at).toLocaleString(locale)} · {r.records}{msg("m_d7df3ce8a2a59df1")}{" "}
            {r.files}{msg("m_87c8aacffa903236")}</p>
        ))}
    </section>
  );
}
