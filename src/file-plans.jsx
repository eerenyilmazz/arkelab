import { msg, locale } from './i18n.mjs';
import React, { useState } from "react";
export function FilesPlan({ plan, update, done }) {
  const [resolutions, setResolutions] = useState({}),
    [busy, setBusy] = useState(false);
  const resolve = (path, value) =>
    setResolutions((old) => ({ ...old, [path]: { ...old[path], ...value } }));
  const ready = plan.files.every(
    (f) => !f.conflict || resolutions[f.path]?.mode,
  );
  return (
    <section className="files-plan">
      <h3>
        {plan.source.kind === "rollback"
          ? msg("m_842fb9ccdd5f990b")
          : msg("m_e3934501472f0fb2")}
      </h3>
      <p>
        {plan.files.length}{msg("m_b50ff1c4cd6a39f1")}</p>
      {plan.files.map((f) => (
        <article className="update-file" key={f.path}>
          <strong>{f.path}</strong>
          <span className="tag">
            {f.conflict
              ? msg("m_ef179f25624c3775")
              : f.before === f.after
                ? msg("m_76cdc0fc86d15502")
                : f.after === null
                  ? msg("m_b15b891f0dca6c54")
                  : f.before === null
                    ? msg("m_ba848ef2488d8578")
                    : msg("m_a90f58961de88d00")}
          </span>
          <details>
            <summary>{msg("m_b9061d5f9275b8b5")}</summary>
            <div className="compare">
              <div>
                <strong>{msg("m_c9809cb125806a99")}</strong>
                <pre>{f.before === null ? msg("m_f15501e4caf61d22") : f.before}</pre>
              </div>
              <div>
                <strong>{msg("m_765eb2f15309fe7b")}</strong>
                <pre>{f.after === null ? msg("m_c6f837da3229214e") : f.after}</pre>
              </div>
            </div>
          </details>
          {f.conflict && (
            <>
              <label className="agent-question">{msg("m_e1de122c7934d596")}{f.path}
                <select
                  aria-label={msg("m_7c9d4f6018239ba3") + f.path}
                  value={resolutions[f.path]?.mode || ""}
                  onChange={(e) =>
                    resolve(f.path, {
                      mode: e.target.value,
                      content: f.after || "",
                    })
                  }
                >
                  <option value="">{msg("m_a747c91236f8ac71")}</option>
                  <option value="local">{msg("m_624080e844f9cc8f")}</option>
                  <option value="incoming">
                    {f.incoming === null
                      ? msg("m_354cec3aa1eca3fa")
                      : msg("m_fcee6c7055f7ef17")}
                  </option>
                  <option value="manual">{msg("m_d2be36f41fac5802")}</option>
                </select>
              </label>
              <details>
                <summary>{msg("m_569844a2c4b37ede")}</summary>
                <div className="compare">
                  <pre>{f.base ?? msg("m_0e9c87a4b02a442b")}</pre>
                  <pre>{f.incoming ?? msg("m_1121f8a48e2f7225")}</pre>
                </div>
              </details>
              {resolutions[f.path]?.mode === "manual" && (
                <textarea
                  aria-label={msg("m_fa48407d129d7e22") + f.path}
                  className="merge-editor"
                  value={resolutions[f.path].content}
                  onChange={(e) => resolve(f.path, { content: e.target.value })}
                />
              )}
            </>
          )}
        </article>
      ))}
      <button
        disabled={busy || !ready}
        onClick={async () => {
          setBusy(true);
          try {
            if (
              await update("files:apply", {
                id: plan.id,
                hash: plan.hash,
                resolutions,
              })
            )
              done();
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy
          ? msg("m_b191668e82bb01a8")
          : plan.source.kind === "rollback"
            ? msg("m_f62a2ec7fa13b5af")
            : msg("m_a11091025378b8f8")}
      </button>
    </section>
  );
}
export function FileRecovery({ state, project, call, selectPlan }) {
  const records =
    state.fileTransactions
      ?.filter((r) => r.projectId === project)
      .slice()
      .reverse() || [];
  if (!records.length) return null;
  return (
    <section>
      <h3>{msg("m_00332fe637b6e553")}</h3>
      {records.map((r) => (
        <div className="domain-row" key={r.id}>
          <div>
            <strong>
              {r.source.kind} ·{" "}
              {{
                applied: "Applied",
                applying: "Interruption check required",
                interrupted: "Interrupted",
                "rolled-back": "Rolled back",
              }[r.status] || r.status}
            </strong>
            <small>
              {new Date(r.createdAt).toLocaleString(locale)} ·{" "}
              {r.changes.length}{msg("m_87c8aacffa903236")}</small>
            {r.error && <small>{r.error}</small>}
          </div>
          {["applied", "applying", "interrupted"].includes(r.status) &&
            !r.source.rollbackOf && (
              <button
                onClick={async () =>
                  selectPlan(
                    await call("files:rollback", {
                      projectId: project,
                      transactionId: r.id,
                    }),
                  )
                }
              >{msg("m_9d3d2968332893a7")}</button>
            )}
        </div>
      ))}
    </section>
  );
}
