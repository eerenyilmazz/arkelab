import { msg } from './i18n.mjs';
import React, { useEffect, useState } from "react";
import { FilesPlan, FileRecovery } from "./file-plans.jsx";
export function FilePackages({ state, project, call, update }) {
  const [selected, setSelected] = useState(""),
    [values, setValues] = useState({}),
    [plan, setPlan] = useState(null),
    [id, setId] = useState("my.project-package"),
    [version, setVersion] = useState("1.0.0"),
    [name, setName] = useState("My project files"),
    [paths, setPaths] = useState("README.md"),
    [schema, setSchema] = useState(
      '{"name":{"type":"string","default":"Example"}}',
    ),
    [draft, setDraft] = useState(""),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const bundle = state.filePackages?.find(
    (p) => `${p.id}@${p.version}` === selected,
  );
  useEffect(() => setPlan(null), [project, selected]);
  const parse = (text) => {
    try {
      setError("");
      return JSON.parse(text);
    } catch {
      setError("Invalid JSON; check the syntax");
      return null;
    }
  };
  return (
    <section className="domain-page file-packages">
      <h2>{msg("m_90511683ab31c6dd")}</h2>
      <p>{msg("m_6d4ebd327c476253")}</p>
      <button onClick={() => update("bundle:import")}>{msg("m_6e3742716eefd50b")}</button>
      <details>
        <summary>{msg("m_ef95238723aabf40")}</summary>
        <p>{msg("m_5173c169addfbde1")}</p>
        <div className="actions">
          {[
            ["arke.node-http", "Add the Node HTTP starter to the catalog"],
            ["arke.project-note", "Add the parameterized project note to the catalog"],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={async () => {
                if (await update("bundle:builtin", { id })) {
                  setSelected(id + "@1.0.0");
                  const defaults =
                    id === "arke.node-http"
                      ? { name: "my-api", message: "Merhaba ArkeLab" }
                      : { name: "design-notes", title: "Project notes" };
                  setValues(defaults);
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </details>
      <div className="service-form">
        <label>{msg("m_fe0b3d6f205e8c14")}<select
            aria-label={msg("m_b7fc3fc8a37d0899")}
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              const p = state.filePackages.find(
                (p) => `${p.id}@${p.version}` === e.target.value,
              );
              setValues(
                Object.fromEntries(
                  Object.entries(p?.parameters || {}).map(([key, rule]) => [
                    key,
                    rule.default,
                  ]),
                ),
              );
            }}
          >
            <option value="">{msg("m_0d68d966b6dc2b3c")}</option>
            {state.filePackages?.map((p) => (
              <option
                key={`${p.id}@${p.version}`}
                value={`${p.id}@${p.version}`}
              >
                {p.name} · {p.version}
              </option>
            ))}
          </select>
        </label>
      </div>
      {bundle && (
        <>
          <form
            className="stack-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setPlan(
                await call("bundle:plan", {
                  projectId: project,
                  bundleId: bundle.id,
                  version: bundle.version,
                  parameters: values,
                }),
              );
            }}
          >
            {Object.entries(bundle.parameters).map(([key, rule]) => (
              <label key={key}>
                {key}
                {rule.enum ? (
                  <select
                    aria-label={msg("m_75d5cb4e410a8cf7") + key}
                    value={String(values[key] ?? "")}
                    onChange={(e) =>
                      setValues((old) => ({
                        ...old,
                        [key]:
                          rule.type === "number"
                            ? Number(e.target.value)
                            : rule.type === "boolean"
                              ? e.target.value === "true"
                              : e.target.value,
                      }))
                    }
                  >
                    {rule.enum.map((value) => (
                      <option key={String(value)} value={String(value)}>
                        {String(value)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={msg("m_75d5cb4e410a8cf7") + key}
                    type={
                      rule.type === "boolean"
                        ? "checkbox"
                        : rule.type === "number"
                          ? "number"
                          : "text"
                    }
                    {...(rule.type === "boolean"
                      ? { checked: !!values[key] }
                      : { value: values[key] ?? "" })}
                    onChange={(e) =>
                      setValues((old) => ({
                        ...old,
                        [key]:
                          rule.type === "boolean"
                            ? e.target.checked
                            : rule.type === "number"
                              ? Number(e.target.value)
                              : e.target.value,
                      }))
                    }
                  />
                )}
              </label>
            ))}
            <button disabled={!project}>{msg("m_8e1f2946279b679f")}</button>
          </form>
          <button
            onClick={() =>
              call("bundle:export", {
                bundleId: bundle.id,
                version: bundle.version,
              })
            }
          >{msg("m_d255d546b861f922")}</button>
        </>
      )}
      {plan && (
        <FilesPlan
          key={plan.id}
          plan={plan}
          update={update}
          done={() => setPlan(null)}
        />
      )}
      <FileRecovery {...{ state, project, call }} selectPlan={setPlan} />
      <h2>{msg("m_75955464a89a752a")}</h2>
      <p>{msg("m_2079771bc4da816e")}</p>
      <form
        className="stack-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const parameters = parse(schema);
          if (!parameters) return;
          const result = await call("bundle:capture", {
            projectId: project,
            id,
            version,
            name,
            paths: paths
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
            parameters,
          });
          if (result) {
            setDraft(JSON.stringify(result.draft, null, 2));
            setNotice(`${result.redactions} maskeleme · ${result.warning}`);
          }
        }}
      >
        <label>{msg("m_02555cfa754d1b5a")}<input
            aria-label={msg("m_3ae09dffd35a39bc")}
            value={id}
            onChange={(e) => setId(e.target.value)}
            required
          />
        </label>
        <label>{msg("m_a0119b888c422134")}<input
            aria-label={msg("m_ddd2d7af836ead5e")}
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            required
          />
        </label>
        <label>{msg("m_e9007ad9184a8ec6")}<input
            aria-label={msg("m_02e787c9ac3a5f17")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <label>{msg("m_b7c4bbe50986a2df")}<textarea
            aria-label={msg("m_fb3c2d9a5344348e")}
            className="merge-editor"
            value={paths}
            onChange={(e) => setPaths(e.target.value)}
          />
        </label>
        <label>{msg("m_10fb3130042af36d")}<textarea
            aria-label={msg("m_49b05cc738150ac7")}
            className="merge-editor"
            value={schema}
            onChange={(e) => setSchema(e.target.value)}
          />
        </label>
        <button disabled={!project}>{msg("m_f6410f7676784715")}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {draft && (
        <>
          <p>{notice}</p>
          <label className="agent-question">{msg("m_b00df1fc04492094")}<textarea
              aria-label={msg("m_b00df1fc04492094")}
              className="merge-editor"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <button
            onClick={async () => {
              const bundle = parse(draft);
              if (bundle && (await update("bundle:save", { bundle }))) {
                setSelected(`${bundle.id}@${bundle.version}`);
                setValues(
                  Object.fromEntries(
                    Object.entries(bundle.parameters || {}).map(
                      ([key, rule]) => [key, rule.default],
                    ),
                  ),
                );
                setNotice(
                  "The reviewed version was saved to the local catalog; not applied to the project yet",
                );
              }
            }}
          >{msg("m_0a3a290323ce2d68")}</button>
        </>
      )}
    </section>
  );
}
