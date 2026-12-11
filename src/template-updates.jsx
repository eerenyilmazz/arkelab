import { msg, locale } from './i18n.mjs';
import React, { useEffect, useState } from "react";
export function TemplateUpdates({ state, project, call, update }) {
  const [plan, setPlan] = useState(null),
    [resolutions, setResolutions] = useState({}),
    [rollback, setRollback] = useState(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    setPlan(null);
    setRollback(null);
    setResolutions({});
  }, [project]);
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const resolve = (file, value) =>
    setResolutions((old) => ({ ...old, [file]: { ...old[file], ...value } }));
  const ready = plan?.files.every(
    (f) => !f.conflict || resolutions[f.path]?.mode,
  );
  return (
    <section className="template-updates">
      <h2>{msg("m_4a0f0a14a2245095")}</h2>
      <p>{msg("m_c287cb0f2f295940")}</p>
      <button
        disabled={busy || !project}
        onClick={() =>
          run(async () => {
            setPlan(await call("template:update-plan", { projectId: project }));
            setRollback(null);
            setResolutions({});
          })
        }
      >
        {busy ? msg("m_074e464dc790ee4a") : msg("m_3efbd6f446a708b2")}
      </button>
      {plan && (
        <div className="update-plan">
          <p>
            {plan.from} → {plan.to}{msg("m_ceb649c0de8292b2")}</p>
          {plan.files.map((f) => (
            <article className="update-file" key={f.path}>
              <h3>
                {f.path}{" "}
                <span className="tag">
                  {f.conflict
                    ? msg("m_b1c8162c16b9a37d")
                    : f.local === f.merged
                      ? msg("m_ebf6c8f10e3409e0")
                      : msg("m_cf445addbbaee89d")}
                </span>
              </h3>
              <details>
                <summary>{msg("m_201ad492e7b6313f")}</summary>
                <div className="three-way">
                  <div>
                    <h4>{msg("m_73befe7fbcfcf83d")}</h4>
                    <pre>{f.base}</pre>
                  </div>
                  <div>
                    <h4>{msg("m_f63564ddf32b76a5")}</h4>
                    <pre>{f.local}</pre>
                  </div>
                  <div>
                    <h4>{msg("m_87206f3489c2a88b")}</h4>
                    <pre>{f.incoming}</pre>
                  </div>
                </div>
              </details>
              {f.conflict ? (
                <>
                  <label>{msg("m_e1de122c7934d596")}{f.path}
                    <select
                      aria-label={msg("m_e1de122c7934d596") + f.path}
                      value={resolutions[f.path]?.mode || ""}
                      onChange={(e) =>
                        resolve(f.path, {
                          mode: e.target.value,
                          content: f.merged,
                        })
                      }
                    >
                      <option value="">{msg("m_4af5bc9d2ccd26ec")}</option>
                      <option value="local">{msg("m_d2508dae982bd5f3")}</option>
                      <option value="incoming">{msg("m_f52ea19108b7580a")}</option>
                      <option value="manual">{msg("m_a2e07753997b039f")}</option>
                    </select>
                  </label>
                  {resolutions[f.path]?.mode === "manual" && (
                    <label>{msg("m_4dea29bcea4f2518")}{f.path}
                      <textarea
                        aria-label={msg("m_4dea29bcea4f2518") + f.path}
                        className="merge-editor"
                        value={resolutions[f.path].content}
                        onChange={(e) =>
                          resolve(f.path, { content: e.target.value })
                        }
                        spellCheck={false}
                      />
                    </label>
                  )}
                </>
              ) : (
                <details>
                  <summary>{msg("m_9c720c0b99a2eeb7")}</summary>
                  <pre>{f.merged}</pre>
                </details>
              )}
            </article>
          ))}
          <p>{msg("m_55ad0b44d6a76730")}{plan.to}{msg("m_fea3a484fd967350")}</p>
          <button
            disabled={busy || !ready}
            onClick={() =>
              run(async () => {
                if (
                  await update("template:update-apply", {
                    id: plan.id,
                    hash: plan.hash,
                    resolutions,
                  })
                )
                  setPlan(null);
              })
            }
          >{msg("m_4e8758f70ac8be2d")}</button>
        </div>
      )}
      <h3>{msg("m_cf3ad7f167de3a69")}</h3>
      {!(state.templateUpdates || []).some((r) => r.projectId === project) && (
        <p>{msg("m_bb024654569ad188")}</p>
      )}
      {(state.templateUpdates || [])
        .filter((r) => r.projectId === project)
        .slice()
        .reverse()
        .map((r) => (
          <div className="update-file" key={r.id}>
            <strong>
              {r.type === "rollback" ? msg("m_4d4d69b2e15087af") : msg("m_1846cf9460df9227", { value0: (r.from), value1: (r.to) })} ·{" "}
              {{
                applied: "Applied",
                applying: "Interruption check required",
                interrupted: "Interrupted",
                "rolled-back": "Rolled back",
              }[r.status] || r.status}
            </strong>
            <p>
              {new Date(r.createdAt).toLocaleString(locale)}
              {r.error ? " · " + r.error : ""}
            </p>
            {r.type !== "rollback" &&
              ["applied", "applying", "interrupted"].includes(r.status) && (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      setRollback(
                        await call("template:rollback-plan", {
                          projectId: project,
                          updateId: r.id,
                        }),
                      );
                      setPlan(null);
                    })
                  }
                >{msg("m_2ace74aecd85b06d")}</button>
              )}
          </div>
        ))}
      {rollback && (
        <div className="update-plan">
          <h3>{msg("m_842fb9ccdd5f990b")}</h3>
          <p>{msg("m_ef815718c96a1c6c")}</p>
          {rollback.changes.map((f) => (
            <details key={f.path}>
              <summary>{f.path}</summary>
              <div className="compare">
                <pre>{f.before}</pre>
                <pre>{f.after}</pre>
              </div>
            </details>
          ))}
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (
                  await update("template:rollback-apply", {
                    id: rollback.id,
                    hash: rollback.hash,
                  })
                )
                  setRollback(null);
              })
            }
          >{msg("m_f62a2ec7fa13b5af")}</button>
        </div>
      )}
    </section>
  );
}
