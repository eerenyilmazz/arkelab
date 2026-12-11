import { msg } from './i18n.mjs';
import React, { useState } from "react";
export function ScopeSearch({ state, project, call }) {
  const [type, setType] = useState("project"),
    [id, setId] = useState(project),
    [query, setQuery] = useState(""),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false);
  const options = type === "project" ? state.projects : [{ id: "arkelab", name: "All projects" }];
  return (
    <section>
      <h2>{msg("m_542b18b1a34a8580")}</h2>
      <p>{msg("m_9d85be3585392ece")}</p>
      <form
        className="stack-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            setResult(
              await call("scope:search", { scope: { type, id }, query }),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>{msg("m_519175b7a48c06e7")}<select
            aria-label={msg("m_58ebf12702b9257c")}
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setId("");
              setResult(null);
            }}
          >
            <option value="project">{msg("m_7b321d627cb15a81")}</option>
            <option value="global">{msg("m_1191aff270da2a35")}</option>
          </select>
        </label>
        <label>{msg("m_2c8ac9b4b1c3e96b")}<select
            aria-label={msg("m_d6a735e84d757832")}
            required
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              setResult(null);
            }}
          >
            <option value="">{msg("m_cada910ce0797e7b")}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>{msg("m_fe50704d35417476")}<input
            required
            minLength={2}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button disabled={busy || !id}>
          {busy ? msg("m_72f3361a6cdae4d5") : msg("m_61c6d4d346d76baa")}
        </button>
      </form>
      {result && (
        <>
          <p>
            {result.results.length}{msg("m_40296f643a547a39")}{result.searchedProjects.length}{" "}{msg("m_d5d6b34ec24d82e6")}{result.truncated
              ? msg("m_746a5b311ac2a38d")
              : ""}
          </p>
          {result.errors.map((e) => (
            <p role="alert" key={e.projectId}>
              {state.projects.find((p) => p.id === e.projectId)?.name}:{" "}
              {e.message}
            </p>
          ))}
          {result.results.map((r, i) => (
            <div className="search-result" key={i}>
              <strong>
                {r.projectName} · {r.file}:{r.line}
              </strong>
              <pre>{r.text}</pre>
              <small>{msg("m_c4a314da6ad92e0a")}{r.hash}</small>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
