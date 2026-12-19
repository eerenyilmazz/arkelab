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

**Status (CI `smoke` job, non-blocking):** 4/40 pass — `daily-briefing-ui`, `terminal-phase1`, `terminal-shell`, `terminal-workspace-ui`. The same 36 fail on the code before the engineering refactor with identical reasons, so the tests have drifted from the app:
- 13 wait for the removed onboarding heading "Continue production from here."
- 5 launch an old packaged Windows build (`release/v0.x.0/win-unpacked/ArkeLab Dev.exe`).
- The rest look for navigation items, CSS classes or screens that the navigation simplification removed (`.two-columns`, `.nexus-v5`, "Links", "My account", "Files and commands"), or time out at 180 s.

Next: update or delete each stale test, then make the `smoke` job blocking.
