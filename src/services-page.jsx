import { msg, locale } from './i18n.mjs';
import React, { useEffect, useState } from "react";
import { Play, Square, RefreshCw } from "lucide-react";
const mb = (n) =>
  (n / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 0 }) +
  " MB";
const statuses = {
  starting: msg("m_44d99c0a04c9d34a"),
  running: msg("m_961da75d91e690a4"),
  stopping: msg("m_eac046002157fec4"),
  "stop-failed": msg("m_7c60a12d9dcd5e86"),
  stopped: msg("m_7c925a8624f1ac37"),
  exited: msg("m_9ecfaa1a2e776343"),
  failed: msg("m_f0873175a8812f94"),
  interrupted: msg("m_37b4fd6a6f8562df"),
};
export function ServicesPage({ state, project, call, update }) {
  const [scan, setScan] = useState(null),
    [script, setScript] = useState(""),
    [port, setPort] = useState(""),
    [plan, setPlan] = useState(null),
    [records, setRecords] = useState([]),
    [resources, setResources] = useState(null),
    [previews, setPreviews] = useState([]),
    [captureNotice, setCaptureNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [limits, setLimits] = useState({
      maxServices: 2,
      maxRecipes: 2,
      maxAgents: 4,
      maxModels: 1,
    });
  useEffect(
    () =>
      setLimits({
        maxServices: 2,
        maxRecipes: 2,
        maxAgents: 4,
        maxModels: 1,
        ...state.preferences?.resourceLimits,
      }),
    [state.profile?.id, state.preferences?.resourceLimits],
  );
  useEffect(() => {
    setScan(null);
    setScript("");
    setPlan(null);
    setRecords([]);
    setResources(null);
    setPreviews([]);
    setCaptureNotice("");
    let cancelled = false,
      pending = false;
    const refresh = async () => {
      if (!project || pending) return;
      pending = true;
      try {
        const [items, sample, previewItems] = await Promise.all([
          call("service:list", { projectId: project }, true),
          call("resource:snapshot", undefined, true),
          call("preview:list", { projectId: project }, true),
        ]);
        if (!cancelled) {
          if (items) setRecords(items);
          if (sample) setResources(sample);
          if (previewItems) setPreviews(previewItems);
        }
      } finally {
        pending = false;
      }
    };
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [project, state.profile?.id]);
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="domain-page services-page">
      <h2>{msg("m_660bceb843123c0b")}</h2>
      <p>{msg("m_f3779f7b38c9f049")}</p>
      <button
        disabled={!project || busy}
        onClick={() =>
          run(async () => {
            const result = await call("project:scan", { projectId: project });
            if (result) {
              setScan(result);
              setScript("");
              setPlan(null);
            }
          })
        }
      >
        <RefreshCw size={14} />{msg("m_bcbb8192457b2d92")}</button>
      {scan && (
        <form
          className="service-form"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () =>
              setPlan(
                await call("service:plan", {
                  projectId: project,
                  script,
                  port: port ? Number(port) : null,
                }),
              ),
            );
          }}
        >
          <label>{msg("m_46f388e87c86c04d")}<select
              aria-label={msg("m_cd515f2f8c404f4b")}
              required
              value={script}
              onChange={(e) => {
                setScript(e.target.value);
                setPlan(null);
              }}
            >
              <option value="">{msg("m_62dccf7747449b18")}</option>
              {Object.keys(scan.scripts).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>{msg("m_2fe456791cdf1cd3")}<input
              aria-label={msg("m_832ad923779ba19c")}
              type="number"
              min="1"
              max="65535"
              placeholder={msg("m_1f0ba0fe5102ef95")}
              value={port}
              onChange={(e) => {
                setPort(e.target.value);
                setPlan(null);
              }}
            />
          </label>
          <button disabled={busy || !script}>{msg("m_6ffe096db9646cb2")}</button>
          {!Object.keys(scan.scripts).length && (
            <p>{msg("m_e788d34a3c55cd4c")}</p>
          )}
        </form>
      )}
      {plan && (
        <div className="service-plan">
          <h3>{plan.command}</h3>
          <p>
            {plan.port
              ? msg("m_70c70455b3d0c271", { value0: (plan.port), value1: (plan.port) })
              : msg("m_0cd65f4aa20b72be")}
          </p>
          {plan.lifecycle.map((step) => (
            <div className="service-step" key={step.name}>
              <strong>{step.name}</strong>
              <code>{step.command}</code>
            </div>
          ))}
          <p>{msg("m_d164d899ce8ccfa2")}</p>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (
                  await update("service:start", {
                    id: plan.id,
                    hash: plan.hash,
                  })
                )
                  setPlan(null);
              })
            }
          >
            <Play size={14} />{msg("m_91da99fc79709957")}</button>
        </div>
      )}
      <h2>{msg("m_d93aec57d2381682")}</h2>
      {!records.length && (
        <p>{msg("m_ff1db03287c30722")}</p>
      )}
      {[...records].reverse().map((record) => (
        <article className="service-record" key={record.id}>
          <div className="domain-row">
            <div>
              <strong>{record.command}</strong>
              <small>
                {statuses[record.status] || record.status} ·{" "}
                {record.pid ? msg("m_8effd25f02e376c6", { value0: (record.pid) }) : msg("m_b87a5375408d00f6")} ·{" "}
                {new Date(record.startedAt).toLocaleString(locale)}
              </small>
            </div>
            {record.managed && (
              <button
                disabled={busy || record.status === "stopping"}
                onClick={() =>
                  run(() =>
                    update("service:stop", {
                      projectId: project,
                      id: record.id,
                    }),
                  )
                }
              >
                <Square size={13} />{msg("m_e272006fe1843bc9")}</button>
            )}
          </div>
          <p>
            {record.port
              ? msg("m_717227e679ad1f34", { value0: (record.port), value1: (record.portReachable ? "responding" : "not responding") })
              : msg("m_abd39ab0f5e9a829")}
          </p>
          {record.error && <p role="alert">{record.error}</p>}
          {record.logError && <p role="alert">{record.logError}</p>}
          {record.managed && record.port && record.status === "running" && (
            <details>
              <summary>{msg("m_ba65c6448a42e9f4")}</summary>
              <p>{msg("m_c492cc895fc6c3ee")}</p>
              <button
                disabled={busy}
                onClick={() =>
                  run(() =>
                    call("service:preview", {
                      projectId: project,
                      id: record.id,
                    }),
                  )
                }
              >{msg("m_5cf4b8de160ea316")}</button>
              {previews
                .filter((p) => p.serviceId === record.id)
                .map((p) => (
                  <button
                    key={p.id}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const result = await call("preview:capture", {
                          projectId: project,
                          id: p.id,
                        });
                        if (result)
                          setCaptureNotice("Saved: " + result.path);
                      })
                    }
                  >{msg("m_38e910cff1735eff")}{p.id}{msg("m_acff00bd7da81d93")}</button>
                ))}
              <p>{msg("m_1edfe0e9faab14b7")}</p>
              {captureNotice && <p role="status">{captureNotice}</p>}
            </details>
          )}
          <details>
            <summary>{msg("m_4aa8d67f13fb587f")}{record.discardedCharacters
                ? msg("m_608aa1e9b09c3a15", { value0: (record.discardedCharacters.toLocaleString(locale)) })
                : ""}
            </summary>
            <pre className="service-log">
              {record.output || msg("m_6cda494d9964e179")}
            </pre>
          </details>
          {record.managed && record.port && (
            <LocalApi project={project} record={record} call={call} />
          )}
          <small>{msg("m_0e8d166ae916af7c")}{" "}
            {record.finishedAt
              ? msg("m_97157ad032b0f04d") +
                new Date(record.finishedAt).toLocaleString(locale) +
                msg("m_8553d262f2e72f5f") +
                (record.exitCode ?? msg("m_be41c575efb506f8"))
              : ""}
          </small>
        </article>
      ))}
      <h2>{msg("m_a83abdb3920f9673")}</h2>
      {resources ? (
        <dl className="resource-readings">
          <div>
            <dt>{msg("m_e58dd56ba28231bf")}</dt>
            <dd>
              {resources.systemCpuPercent === null
                ? msg("m_5094b244f09fa94c")
                : resources.systemCpuPercent.toLocaleString(locale, {
                    maximumFractionDigits: 1,
                  }) + "%"}
            </dd>
          </div>
          <div>
            <dt>{msg("m_93631ff177de7554")}</dt>
            <dd>
              {mb(resources.totalMemory - resources.freeMemory)} /{" "}
              {mb(resources.totalMemory)}
            </dd>
          </div>
          <div>
            <dt>{msg("m_94b3bc7b2782ae06")}</dt>
            <dd>{mb(resources.mainProcessRss)}</dd>
          </div>
          <div>
            <dt>{msg("m_d9687cefd4598452")}</dt>
            <dd>
              {resources.activeServices}{msg("m_b79463119a0d71d6")}{resources.activeRecipes}{" "}{msg("m_4b8f41731a85ad45")}{resources.activeAgents}{msg("m_aa52a48c9e1b0d62")}{" "}
              {resources.activeModels || 0}{msg("m_eed21f29fa616358")}</dd>
          </div>
        </dl>
      ) : (
        <p>{msg("m_9c40fb72fa89700a")}</p>
      )}
      <p>{msg("m_7d7fe37cdbe06b76")}</p>
      <h2>{msg("m_15cecdf4b2271017")}</h2>
      <form
        className="service-limits"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => update("resource:limits", limits));
        }}
      >
        {[
          ["maxServices", "Service", 4],
          ["maxRecipes", "Recipe / build", 4],
          ["maxAgents", "Agent terminal", 6],
          ["maxModels", "Local model", 4],
        ].map(([key, label, max]) => (
          <label key={key}>
            {label}
            <input
              aria-label={label + msg("m_58538b558c34ae61")}
              type="number"
              min="1"
              max={max}
              required
              value={limits[key]}
              onChange={(e) =>
                setLimits((old) => ({ ...old, [key]: Number(e.target.value) }))
              }
            />
          </label>
        ))}
        <button disabled={busy}>{msg("m_92622d6817c78c84")}</button>
      </form>
      <p>{msg("m_919752b0481c4597")}</p>
    </section>
  );
}
function LocalApi({ project, record, call }) {
  const [method, setMethod] = useState("GET"),
    [path, setPath] = useState("/"),
    [body, setBody] = useState(""),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false);
  return (
    <details className="local-api">
      <summary>{msg("m_e6ea050ce2b84f5b")}</summary>
      <p>{msg("m_9ec564639cd4cb48")}{record.port}{msg("m_900f4227b9927792")}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setResult(null);
          try {
            setResult(
              await call("service:request", {
                projectId: project,
                id: record.id,
                method,
                path,
                body: method === "GET" ? "" : body,
              }),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="service-form">
          <label>{msg("m_916fcb84069105cb")}<select
              disabled={busy}
              aria-label={msg("m_70f19054d98c8408")}
              value={method}
              onChange={(e) => {
                setMethod(e.target.value);
                setResult(null);
              }}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>{msg("m_d98eac03043322d7")}<input
              disabled={busy}
              aria-label={msg("m_2c0b5ad4a8d14ec8")}
              required
              maxLength={2000}
              value={path}
              onChange={(e) => {
                setPath(e.target.value);
                setResult(null);
              }}
            />
          </label>
          <button disabled={busy}>
            {busy ? msg("m_1f445abfeaedd863") : msg("m_77ee532019713e46")}
          </button>
        </div>
        {method !== "GET" && (
          <label className="api-body-label">{msg("m_92f0ab0547e48c58")}<textarea
              disabled={busy}
              aria-label={msg("m_a8d919d209b586b9")}
              className="merge-editor"
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setResult(null);
              }}
              spellCheck={false}
            />
          </label>
        )}
      </form>
      {result && (
        <div className="api-result" role="status">
          <p>
            {result.method} {result.url}
            <br />{msg("m_05529e9fe8b9a8ea")}{result.status} · {result.durationMs}{msg("m_d4024aacf934f873")}{" "}
            {result.bytes.toLocaleString(locale)}{msg("m_c7d97b7dbe15b2f1")}{" "}
            {result.contentType || msg("m_6ad219fe49b1ba7d")}
            {result.truncated ? msg("m_65c8004d452e95bb") : ""}
          </p>
          <pre>{result.text || msg("m_c0d9c1d58e68938b")}</pre>
        </div>
      )}
    </details>
  );
}
