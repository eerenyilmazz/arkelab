import { msg, locale } from './i18n.mjs';
import React, { useState } from "react";
const labels = {
  queued: "Waiting to send",
  sending: "Result verification required",
  uncertain: "Result uncertain",
  conflict: "Conflict",
  blocked: "Engellendi",
  completed: "Verified",
  cancelled: "Cancelled",
};
export function JiraQueue({ connection: c, call, update }) {
  const [key, setKey] = useState(""),
    [plan, setPlan] = useState(null),
    [transition, setTransition] = useState(""),
    [busy, setBusy] = useState(false);
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const selected = plan?.transitions.find((t) => t.id === transition);
  return (
    <section className="jira-queue" aria-label={msg("m_9a0283a102295a50")}>
      <h3>{msg("m_ea2dcffaf0d0df48")}</h3>
      <p>{msg("m_4ed5b66be2cc96a4")}</p>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const result = await call("jira:transitions", { id: c.id, key });
            if (result) {
              setPlan(result);
              setTransition("");
            }
          });
        }}
      >
        <label>{msg("m_d0a5ef7e98b3b80c")}<input
            value={key}
            placeholder={c.projectKey + "-123"}
            required
            onChange={(e) => {
              setKey(e.target.value.toUpperCase());
              setPlan(null);
              setTransition("");
            }}
            list={"jira-issues-" + c.id}
          />
        </label>
        <datalist id={"jira-issues-" + c.id}>
          {c.cache?.issues?.map((i) => (
            <option key={i.key} value={i.key}>
              {i.title}
            </option>
          ))}
        </datalist>
        <button disabled={busy || !c.ui}>
          {busy ? msg("m_de3958b10b289ea9") : msg("m_b052629d0ec683b2")}
        </button>
      </form>
      {plan && (
        <div className="jira-plan">
          <strong>
            {plan.key} · {plan.title}
          </strong>
          <p>{msg("m_1ed6d83531967bd7")}{plan.from}{msg("m_fc0c9b07463e7b87")}{plan.expectedUpdated}
          </p>
          <label>{msg("m_e5b9d2433e28cd42")}<select
              aria-label={msg("m_e5b9d2433e28cd42")}
              value={transition}
              onChange={(e) => setTransition(e.target.value)}
            >
              <option value="">{msg("m_bd7cee7657b60073")}</option>
              {plan.transitions.map((t) => (
                <option key={t.id} value={t.id} disabled={t.requiresFields}>
                  {t.name} → {t.to}
                  {t.requiresFields
                    ? msg("m_73e5fb19d8183880")
                    : ""}
                </option>
              ))}
            </select>
          </label>
          {!plan.transitions.length && (
            <p>{msg("m_7aec4259baa0211f")}</p>
          )}
          {selected && (
            <p>
              {plan.from} → {selected.to}{msg("m_9ffe272052498f40")}</p>
          )}
          <button
            disabled={busy || !c.ui || !selected || selected.requiresFields}
            onClick={() =>
              run(async () => {
                const result = await update("jira:enqueue", {
                  id: c.id,
                  planId: plan.id,
                  transitionId: transition,
                });
                if (result) {
                  setPlan(null);
                  setTransition("");
                }
              })
            }
          >{msg("m_8f548ab511582d12")}</button>
        </div>
      )}
      <h3>{msg("m_20d5e5c010ddb5f4")}</h3>
      {!c.outbox?.length && <p>{msg("m_87e7b2613371f2b5")}</p>}
      {[...(c.outbox || [])].reverse().map((o) => (
        <article className="jira-operation" key={o.id}>
          <div className="domain-row">
            <strong>
              {o.type === "create"
                ? msg("m_3818976f4f4244c3") + o.title
                : o.key + " · " + o.from + " → " + o.to}
            </strong>
            <span className="tag">{labels[o.status] || o.status}</span>
          </div>
          {o.marker && (
            <p>{msg("m_f2979a4af295d50a")}{o.marker}
              {o.remoteKey ? msg("m_59e1901946cbd421") + o.remoteKey : ""}
            </p>
          )}
          <p>{o.message || msg("m_3f2adf0648e032cc")}</p>
          <small>
            {new Date(o.createdAt).toLocaleString(locale)}{msg("m_cf90935b7c4dda53")}{" "}
            {o.attempts}
            {o.nextAttemptAt
              ? msg("m_62b48709344282d9") +
                new Date(o.nextAttemptAt).toLocaleString(locale)
              : ""}
          </small>
          <div className="domain-row">
            {["queued", "sending", "uncertain"].includes(o.status) && (
              <button
                disabled={busy || !c.ui}
                onClick={() =>
                  run(() =>
                    update("jira:execute", { id: c.id, operationId: o.id }),
                  )
                }
              >
                {o.status === "queued"
                  ? msg("m_0c01e7a41df5dd1b")
                  : msg("m_d9fd87b7d62ddebe")}
              </button>
            )}
            {["queued", "conflict", "blocked"].includes(o.status) && (
              <button
                disabled={busy || !c.ui}
                onClick={() =>
                  run(() =>
                    update("jira:cancel", { id: c.id, operationId: o.id }),
                  )
                }
              >{msg("m_dad139588dfc9ec8")}</button>
            )}
          </div>
          <details>
            <summary>{msg("m_0be3a25419b3156a")}</summary>
            {o.events?.map((e, index) => (
              <p key={index}>
                <time>{new Date(e.at).toLocaleString(locale)}</time> ·{" "}
                {e.message}
              </p>
            ))}
          </details>
        </article>
      ))}
      <small>{msg("m_c988ba3f218f52b5")}</small>
    </section>
  );
}
