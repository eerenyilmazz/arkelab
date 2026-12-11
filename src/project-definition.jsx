import { msg } from './i18n.mjs';
import React, { useEffect, useState } from "react";
import { FilesPlan, FileRecovery } from "./file-plans.jsx";
import { ProjectPresentation } from "./project-presentation.jsx";
export function ProjectDefinition({ state, project, call, update }) {
  const [commands, setCommands] = useState({}),
    [paths, setPaths] = useState(""),
    [documents, setDocuments] = useState(""),
    [doneCriteria, setDone] = useState(""),
    [taskSource, setSource] = useState("local"),
    [provider, setProvider] = useState(""),
    [scripts, setScripts] = useState({}),
    [plan, setPlan] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setPlan(null);
    setCommands({});
    setScripts({});
    Promise.all([
      call("definition:read", { projectId: project }),
      call("project:scan", { projectId: project }),
    ]).then(([file, scan]) => {
      if (cancelled) return;
      const d = file?.definition;
      setCommands(
        Object.fromEntries(
          ["start", "test", "build"].map((k) => [
            k,
            d?.commands?.[k]?.name || "",
          ]),
        ),
      );
      setPaths(d?.scope?.paths?.join("\n") || "");
      setDocuments(d?.documents?.join("\n") || "");
      setDone(d?.doneCriteria || "");
      setSource(d?.taskSource || "local");
      setScripts(scan?.scripts || {});
    });
    return () => {
      cancelled = true;
    };
  }, [project]);
  return (
    <section className="domain-page">
      <h2>{msg("m_66769172ec3e0fbd")}</h2>
      <p>{msg("m_ce181529f5631a28")}</p>
      <form
        className="stack-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const split = (s) =>
            s
              .split(/\r?\n/)
              .map((x) => x.trim())
              .filter(Boolean);
          setPlan(
            await call("definition:plan", {
              projectId: project,
              values: {
                commands,
                paths: split(paths),
                documents: split(documents),
                doneCriteria,
                taskSource,
              },
              provider: provider || null,
            }),
          );
        }}
      >
        {[
          ["start", "Start"],
          ["test", "Test"],
          ["build", "Build"],
        ].map(([key, label]) => (
          <label key={key}>
            {label}{msg("m_87150cdcb2b7ee13")}<select
              aria-label={msg("m_c963d73d3db6d0bd") + key}
              value={commands[key] || ""}
              onChange={(e) =>
                setCommands((old) => ({ ...old, [key]: e.target.value }))
              }
            >
              <option value="">{msg("m_8b54ce87304e70c9")}</option>
              {Object.keys(scripts).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        ))}
        <label>{msg("m_cf7d87a573b66e46")}<textarea
            aria-label={msg("m_cbd5143748153f6e")}
            className="merge-editor"
            value={paths}
            onChange={(e) => setPaths(e.target.value)}
          />
        </label>
        <label>{msg("m_2210b1c8b6303ca2")}<textarea
            aria-label={msg("m_fdc0ca5b0202301c")}
            className="merge-editor"
            value={documents}
            onChange={(e) => setDocuments(e.target.value)}
          />
        </label>
        <label>{msg("m_953ca24c211ee39d")}<textarea
            aria-label={msg("m_8b90edf6fb0b323f")}
            className="merge-editor"
            value={doneCriteria}
            onChange={(e) => setDone(e.target.value)}
          />
        </label>
        <label>{msg("m_e91e0e89e865e3e9")}<select
            aria-label={msg("m_14e790f3369124fe")}
            value={taskSource}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="local">{msg("m_f63564ddf32b76a5")}</option>
            <option value="jira">{msg("m_8b9b0b3f792de8a6")}</option>
            <option value="mixed">{msg("m_296e71a396fdd4cf")}</option>
          </select>
        </label>
        <label>{msg("m_e004b2293c3b4027")}<select
            aria-label={msg("m_c7e77627f9d3ab5d")}
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="">{msg("m_abc3c93561bb2ddf")}</option>
            <option value="codex">{msg("m_72fc40bea4db9c76")}</option>
            <option value="claude">{msg("m_8fb3a9ed749fd516")}</option>
          </select>
        </label>
        <p>{msg("m_97a5d710d182b740")}</p>
        <button disabled={!project}>{msg("m_e38bf0c13af3aa97")}</button>
      </form>
      {plan && (
        <FilesPlan
          key={plan.id}
          plan={plan}
          update={update}
          done={() => setPlan(null)}
        />
      )}
      <FileRecovery {...{ state, project, call }} selectPlan={setPlan} />
      <ProjectPresentation key={project} {...{ state, project, update }} />
    </section>
  );
}
