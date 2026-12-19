# Agent and contributor rules

Rules for anyone changing this repository, human or agent. The architecture target is ADR-007 in [docs/architecture.md](docs/architecture.md); planned work is in [docs/roadmap.md](docs/roadmap.md).

## Changes
- Small, reversible, backward-compatible pull requests; one topic each. No rewrites.
- New behavior is off by default or keeps the current behavior when no setting is present, with a test that proves it.
- Never push to `main`, force-push or rewrite history. Work on a branch and open a pull request; CI must pass before merge.
- Personal data schema changes add fields; they never remove or reinterpret existing ones without a migration.

## Architecture
- Dependencies point inward: `infrastructure` → `application` → `domain`. Domain code does not import Electron, `fs`, `child_process` or network modules.
- New services take their dependencies through the constructor. Do not add new `Object.assign(Services.prototype, …)` mixins.
- Code that moves to a new layer moves together with tests that pin its current behavior.
- Keep files and functions small; split a file you touch when it grows past about 500 lines. No abstraction without a second use.
- No magic values: name constants. Clear names over comments.

## Quality gates
- New logic gets tests (`node --test`, files in `tests/*.test.mjs`). Existing tests must keep passing and must not be weakened.
- `npm run verify` (tests and build) passes before a pull request.
- `npm run lint` and `npm run typecheck` pass. Existing lint findings are recorded in `eslint-suppressions.json`; new code may not add any, and fixing one means running `npx eslint . --prune-suppressions`.
- New files and files you substantially change start with `// @ts-check` and use JSDoc types; `tsc` only checks those files.

## Product rules
- Visible UI text lives in `src/locales/en.json` and is referenced with `msg("m_…")`; run `npm run i18n:extract`.
- Model-free where possible; writes are shown as a plan and applied after approval (see README Principles).
- Never put real hosts, credentials or company data in code, tests or examples; use fake values.
- Code, commits, pull requests and docs are in English.
