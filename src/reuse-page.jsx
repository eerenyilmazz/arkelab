import { msg } from "./i18n.mjs";
import React, { useEffect, useState, useRef } from "react";
import { FilesPlan } from "./file-plans.jsx";
export function ReusePage({ state, project, call, update, onAdvanced }) {
  const [tab, setTab] = useState("library"),
    [mode, setMode] = useState("snapshot"),
    [name, setName] = useState(""),
    [scan, setScan] = useState(null),
    [paths, setPaths] = useState([]),
    [all, setAll] = useState(true),
    [variables, setVariables] = useState([]),
    [draft, setDraft] = useState(null),
    [selected, setSelected] = useState(""),
    [values, setValues] = useState({}),
    [plan, setPlan] = useState(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const [proposals, setProposals] = useState([]);
  useEffect(() => {
    let cancelled=false, pending=false;
    setProposals([]);
    const refresh=async()=>{if(!project||pending)return;pending=true;try{const items=await call('reuse:proposals',{projectId:project},true);if(!cancelled&&items)setProposals(items);}finally{pending=false;}};
    refresh();const timer=setInterval(refresh,2000);return()=>{cancelled=true;clearInterval(timer);};
  },[project]);
  useEffect(() => {
    generation.current++;
    setScan(null);
    setPaths([]);
    setDraft(null);
    setPlan(null);
    setNotice("");
    return () => {
      generation.current++;
    };
  }, [project]);
  const bundle = state.filePackages?.find(
    (p) => p.id + "@" + p.version === selected,
  );
  const capture = async (e) => {
    e.preventDefault();
    if (new Set(variables.map((v) => v.key)).size !== variables.length) {
      setNotice("Variable names must be different from each other.");
      return;
    }
    setBusy(true);
    const ticket = generation.current;
    setDraft(null);
    try {
      const parameters = Object.fromEntries(
        variables.map((v) => [
          v.key,
          { type: "string", default: v.value, maxLength: 200 },
        ]),
      );
      const result = await call("reuse:capture", {
        projectId: project,
        name,
        mode,
        allFiles: all,
        paths,
        parameters,
      });
      if (result && ticket === generation.current) setDraft(result);
    } finally {
      setBusy(false);
    }
  };
  const choose = (p) => {
    generation.current++;
    setSelected(p.id + "@" + p.version);
    setValues(
      Object.fromEntries(
        Object.entries(p.parameters).map(([key, rule]) => [key, rule.default]),
      ),
    );
    setPlan(null);
  };
  return (
    <section className="reuse-page">
      <section className="agent-template-drafts">
        <h2>{msg("m_b92498e0202ebb72")}</h2>
        <p>{msg("m_227bd767d5897eac")}</p>
        {!proposals.length&&<p>{msg("m_939447ee2cab04be")}</p>}
        {proposals.map(p=><button key={p.proposalId} onClick={()=>{setDraft(p);setTab('capture');setPlan(null);}}>{p.draft.name} · {p.draft.files.length}{msg("m_889f3fe6e860754b")}</button>)}
      </section>
      <p className="task-description">{msg("m_3bf19911aaba921b")}</p>
      <div
        className="screen-tabs"
        role="tablist"
        aria-label={msg("m_94993ceb2f22ea3e")}
      >
        {[
          ["library", "Saved templates"],
          ["capture", "Save a template from the project"],
        ].map(([id, label]) => (
          <button
            role="tab"
            aria-selected={tab === id}
            key={id}
            onClick={() => {
              setTab(id);
              setPlan(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "capture" ? (
        <form className="stack-form reuse-capture" onSubmit={capture}>
          <h2>{msg("m_63c2711c596ed219")}</h2>
          <div className="reuse-modes">
            <label>
              <input
                type="radio"
                name="save-mode"
                checked={mode === "snapshot"}
                onChange={() => {
                  setMode("snapshot");
                  setDraft(null);
                }}
              />
              <span>
                <strong>{msg("m_823f07bdc2af434d")}</strong>
                <small>{msg("m_4eb00e331c3df305")}</small>
              </span>
            </label>
            <label>
              <input
                type="radio"
                name="save-mode"
                checked={mode === "template"}
                onChange={() => {
                  setMode("template");
                  setDraft(null);
                }}
              />
              <span>
                <strong>{msg("m_f6d5fc7b38e5a774")}</strong>
                <small>{msg("m_515620ad3461cdf2")}</small>
              </span>
            </label>
          </div>
          <label>
            {msg("m_55a7433d96656aac")}
            <input
              aria-label={msg("m_55a7433d96656aac")}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setDraft(null);
              }}
              placeholder={msg("m_c05df1196e726a69")}
              required
              maxLength={100}
            />
          </label>
          <div className="actions">
            <button
              type="button"
              disabled={!project}
              onClick={async () => {
                const result = await call("project:scan", {
                  projectId: project,
                });
                if (result) {
                  setScan(result);
                  setPaths(result.files);
                  setDraft(null);
                }
              }}
            >
              {msg("m_034a55b8d86b77ae")}
            </button>
            {scan && (
              <span>
                {scan.files.length}
                {msg("m_a4778522d731c747")}
              </span>
            )}
          </div>
          <p className="task-description">{msg("m_5807c9493e2ae653")}</p>
          {scan && (
            <>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={all}
                  onChange={(e) => {
                    setAll(e.target.checked);
                    setDraft(null);
                  }}
                />
                {msg("m_bfd2328c143bcfdb")}
              </label>
              <details>
                <summary>
                  {msg("m_b5021e932397c3a8")}
                  {all ? scan.files.length : paths.length})
                </summary>
                <div className="capture-files">
                  {scan.files.map((file) => (
                    <label key={file}>
                      <input
                        type="checkbox"
                        checked={all || paths.includes(file)}
                        disabled={all}
                        onChange={(e) => {
                          setPaths((old) =>
                            e.target.checked
                              ? [...old, file]
                              : old.filter((f) => f !== file),
                          );
                          setDraft(null);
                        }}
                      />
                      {file}
                    </label>
                  ))}
                </div>
              </details>
            </>
          )}
          {mode === "template" && (
            <section>
              <h2>{msg("m_48badd0c6eb5fbd6")}</h2>
              <p>{msg("m_577a84cac287e736")}</p>
              {variables.map((v, i) => (
                <div className="variable-row" key={i}>
                  <label>
                    {msg("m_066a792d69333019")}
                    <input
                      aria-label={msg("m_4814d73f883fb41c") + (i + 1)}
                      placeholder={msg("m_1721423524ea1216")}
                      value={v.key}
                      required
                      pattern="[a-z][a-zA-Z0-9_]{0,31}"
                      onChange={(e) => {
                        setVariables((old) =>
                          old.map((x, n) =>
                            n === i ? { ...x, key: e.target.value } : x,
                          ),
                        );
                        setDraft(null);
                      }}
                    />
                  </label>
                  <label>
                    {msg("m_d966805eb97b11c6")}
                    <input
                      aria-label={msg("m_969f5c99175f9563") + (i + 1)}
                      placeholder={msg("m_21cd8240add1162a")}
                      value={v.value}
                      required
                      minLength={3}
                      onChange={(e) => {
                        setVariables((old) =>
                          old.map((x, n) =>
                            n === i ? { ...x, value: e.target.value } : x,
                          ),
                        );
                        setDraft(null);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setVariables((old) => old.filter((_, n) => n !== i));
                      setDraft(null);
                    }}
                  >
                    {msg("m_b88019aa289e7800")}
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={variables.length >= 12}
                onClick={() =>
                  setVariables((old) => [...old, { key: "", value: "" }])
                }
              >
                {msg("m_aadbcb08a58fab08")}
              </button>
            </section>
          )}
          <button
            className="primary"
            disabled={
              !project ||
              !scan ||
              busy ||
              (mode === "template" && !variables.length)
            }
          >
            {busy ? msg("m_52c9f4e5801d168f") : msg("m_59617de24d6fd05e")}
          </button>
        </form>
      ) : (
        <section>
          {!state.filePackages?.length && (
            <div className="empty-state">
              <h2>{msg("m_ecb74ba88307f63a")}</h2>
              <p>{msg("m_1ee1992b7c75f3ef")}</p>
              <button className="primary" onClick={() => setTab("capture")}>
                {msg("m_9445e9a8bdd2438a")}
              </button>
            </div>
          )}
          <div className="reuse-library">
            {state.filePackages?.map((p) => (
              <button
                key={p.id + "@" + p.version}
                className={bundle === p ? "selected" : ""}
                onClick={() => choose(p)}
              >
                <strong>{p.name}</strong>
                <span>
                  {p.files.length}
                  {msg("m_443fcf55c1cc4e40")}
                  {Object.keys(p.parameters).length
                    ? msg("m_4223c26740d40d3a")
                    : msg("m_5df7be865a0d8b48")}
                  {msg("m_63e470a0966610f1")}
                  {p.version}
                </span>
                <span className="reuse-use">{msg("m_90de6b6295523302")}</span>
              </button>
            ))}
          </div>
          {bundle && (
            <section className="reuse-selected">
              <h2>{bundle.name}</h2>
              <p>{msg("m_7c52d0f80ae9dab4")}</p>
              <form
                className="stack-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ticket = ++generation.current;
                  const result = await call("reuse:plan", {
                    projectId: project,
                    bundleId: bundle.id,
                    version: bundle.version,
                    parameters: values,
                  });
                  if (ticket === generation.current) setPlan(result);
                }}
              >
                {Object.entries(bundle.parameters).map(([key, rule]) => (
                  <label key={key}>
                    {key}
                    <input
                      aria-label={msg("m_78a20f66f30cfa3e") + key}
                      value={values[key] ?? ""}
                      onChange={(e) => {
                        generation.current++;
                        setValues((old) => ({
                          ...old,
                          [key]:
                            rule.type === "number"
                              ? Number(e.target.value)
                              : rule.type === "boolean"
                                ? e.target.value === "true"
                                : e.target.value,
                        }));
                        setPlan(null);
                      }}
                      required
                    />
                  </label>
                ))}
                <button className="primary" disabled={!project}>
                  {msg("m_6dfce2fdf823ab05")}
                </button>
              </form>
              <button
                onClick={async () => {
                  const result = await call("reuse:export-script", {
                    bundleId: bundle.id,
                    version: bundle.version,
                  });
                  if (result?.saved)
                    setNotice(
                      "Script saved. Run it with node arkelab-generate.cjs; it asks for the new folder and variables. Uses no agent.",
                    );
                }}
              >
                {msg("m_b3a064981844074b")}
              </button>
              <details>
                <summary>{msg("m_cd3b4d660e45424a")}</summary>
                {bundle.files.map((f) => (
                  <p key={f.path}>{f.path}</p>
                ))}
              </details>
            </section>
          )}
        </section>
      )}
      {draft && tab === "capture" && (
        <section className="capture-review">
          <h2>{msg("m_d35bb2c0a93e12b4")}</h2>
          <h3>{draft.draft.name}</h3>
          {draft.proposalId&&<button onClick={async()=>{if(await update('reuse:dismiss',{projectId:project,id:draft.proposalId})){setProposals(old=>old.filter(p=>p.proposalId!==draft.proposalId));setDraft(null);}}}>{msg("m_228e73b21ce63339")}</button>}
          <p>{msg("m_cb5a1810f09247ee")}</p>
          <dl>{Object.entries(draft.draft.parameters).map(([key,rule])=><div key={key}><dt>{key}</dt><dd>{msg("m_b6555e5be2396759")}<code>{String(rule.default)}</code></dd></div>)}</dl>
          <p>
            {draft.draft.files.length}
            {msg("m_443fcf55c1cc4e40")}
            {Object.keys(draft.draft.parameters).length}
            {msg("m_603a12fd795a461e")}
            {draft.redactions}
            {msg("m_f045adea35a00521")}
            {draft.warning}
          </p>
          <div className="capture-preview">
            {draft.draft.files.map((f) => (
              <details key={f.path}>
                <summary>{f.path}</summary>
                <pre>{f.content}</pre>
              </details>
            ))}
          </div>
          <button
            className="primary"
            onClick={async () => {
              if (await update(draft.proposalId ? 'reuse:accept' : "bundle:save", draft.proposalId ? {projectId:project,id:draft.proposalId} : { bundle: draft.draft })) {
                setProposals(old=>old.filter(p=>p.proposalId!==draft.proposalId));
                choose(draft.draft);
                setDraft(null);
                setTab("library");
                setNotice(
                  "Template saved. You can reuse it by choosing a target project.",
                );
              }
            }}
          >
            {msg("m_3bd29ede986151bd")}
          </button>
        </section>
      )}
      {plan && (
        <FilesPlan
          plan={plan}
          update={update}
          done={() => {
            setPlan(null);
            setNotice(
              "Files applied. You can open the project in the editor and check it.",
            );
          }}
        />
      )}
      {notice && <p role="status">{notice}</p>}
      <details className="workflow-details">
        <summary>{msg("m_c5ce54591804ef9a")}</summary>
        <p>{msg("m_36d7c99f7574c45d")}</p>
        <button onClick={onAdvanced}>{msg("m_8419c8a963f6cc6a")}</button>
      </details>
    </section>
  );
}
