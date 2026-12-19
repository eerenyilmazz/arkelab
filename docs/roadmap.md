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

`tests/*-ui-smoke.mjs` and the other `*smoke.mjs` scripts (about 40) open the Electron app with Playwright, click through the main screens and check for errors. They are not part of `npm test` or CI, so they may have drifted.

- Add one command that runs all smoke tests and prints a pass/fail summary.
- Run them once locally and record which ones already fail, so later failures are not blamed on new changes.
- Run them in CI under a virtual display (`xvfb-run`).

Done when: every smoke test either passes in CI or is listed as a known failure with a reason.
