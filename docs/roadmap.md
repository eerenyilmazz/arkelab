# Roadmap

Planned work that is not started yet. Each item ships as its own small pull request.

## Testing

### Run the UI smoke tests

`tests/*-ui-smoke.mjs` and the other `*smoke.mjs` scripts (about 40) open the Electron app with Playwright, click through the main screens and check for errors. They are not part of `npm test` or CI, so they may have drifted.

- Add one command that runs all smoke tests and prints a pass/fail summary.
- Run them once locally and record which ones already fail, so later failures are not blamed on new changes.
- Run them in CI under a virtual display (`xvfb-run`).

Done when: every smoke test either passes in CI or is listed as a known failure with a reason.
