# Roadmap

Planned work that is not started yet. Each item ships as its own small pull request.

## Engineering foundation

Order: safety net first (no behavior change), then the architecture move. See ADR-007 in [architecture.md](architecture.md).

### Phase A — safety net
1. Tests for critical untested modules: `file-transactions`, `project-definition`, `repository-access`, `source-ownership`.
2. CI on Windows and macOS as well as Linux (the app ships for Windows and macOS).
3. ESLint and `// @ts-check` with JSDoc, enforced first on new and touched files.
4. `AGENTS.md` with the architecture and code rules, so agents follow them too.

### Phase B — layered architecture (ADR-007)
5. A `Store` interface replaces direct `this.data` access.
6. Prototype mixins become standalone services one by one, starting with the most isolated; `Services` stays as a facade.
7. Split `electron/main.cjs` and `src/task-board-panel.jsx` as they are touched.
8. Enforce the layer dependency rule with lint.

Done when: no `Object.assign(Services.prototype, …)` remains and every service is constructed with explicit dependencies.

## Testing

### Run the UI smoke tests

Done. The CI `smoke` job opens the real app under a virtual display and is required:
- `app-navigation-smoke.mjs`: every navigation group, view tab and settings tab opens without renderer errors.
- `app-services-smoke.mjs`: the layered services through real IPC — layout, presentation, decision, feature package, definition with a file plan, Git view, task Git links, handoff, storage cleanup, history and search.
- Terminal, workspace, daily briefing and agent limit smoke tests that were already current.
- Packaged-build tests run only when `ARKE_PACKAGED_EXE` is set.

The 32 stale tests written for earlier versions of the app are archived in `tests/legacy-smoke/` and not run.
