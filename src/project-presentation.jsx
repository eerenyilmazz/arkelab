import { msg } from './i18n.mjs';
import React, { useState } from "react";
export function ProjectPresentation({ state, project, update }) {
  const p = state.projects.find((p) => p.id === project),
    saved = p?.presentation;
  const [phase, setPhase] = useState(saved?.phase || ""),
    [nextStep, setNext] = useState(saved?.nextStep || ""),
    [blockers, setBlockers] = useState(saved?.blockers || ""),
    [color, setColor] = useState(saved?.color || "#d6a584"),
    [columns, setColumns] = useState(
      saved?.columns || {
        todo: msg("m_4ff402d768211082"),
        triage: msg("m_4ffbef3c08edfa38"),
        ready: msg("m_5fa7aac5375c5815"),
        in_progress: msg("m_b4cc4b07c300103a"),
        in_review: msg("m_2677214a9268a547"),
        in_test: msg("m_481a209711855197"),
        blocked: msg("m_18f2a0947f9d6523"),
        done: msg("m_11a6767d5674c7e4"),
        cancelled: msg("m_d353a99eb4556847"),
      },
    );
  return (
    <details>
      <summary>{msg("m_f56ac7c170515fa1")}</summary>
      <form
        className="stack-form"
        onSubmit={(e) => {
          e.preventDefault();
          update("project:presentation", {
            projectId: project,
            values: { phase, nextStep, blockers, color, columns },
          });
        }}
      >
        <p>{msg("m_4f39c0b38d75449f")}</p>
        <label>{msg("m_83f3a293cba3a149")}<input
            maxLength={80}
            value={phase}
            onChange={(e) => setPhase(e.target.value)}
          />
        </label>
        <label>{msg("m_46c8636037080caa")}<textarea
            value={nextStep}
            maxLength={2000}
            onChange={(e) => setNext(e.target.value)}
          />
        </label>
        <label>{msg("m_b704018b8b74d046")}<textarea
            value={blockers}
            maxLength={2000}
            onChange={(e) => setBlockers(e.target.value)}
          />
        </label>
        <label>{msg("m_b6efe3e72d3686d9")}<input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
        </label>
        {Object.keys(columns).map((k) => (
          <label key={k}>{msg("m_7d3bed292e596995")}{k}
            <input
              required
              maxLength={40}
              value={columns[k]}
              onChange={(e) =>
                setColumns((old) => ({ ...old, [k]: e.target.value }))
              }
            />
          </label>
        ))}
        <button>{msg("m_bcea6d8584ee9977")}</button>
      </form>
    </details>
  );
}
