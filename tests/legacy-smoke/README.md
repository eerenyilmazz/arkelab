# Archived smoke tests

These Electron smoke tests were written for earlier versions of the app (old onboarding screen, removed navigation items, packaged Windows builds). They are kept for reference and are **not** run by `scripts/run-smoke.mjs` or CI.

The current smoke suite is `tests/*-smoke.mjs`, mainly `app-navigation-smoke.mjs` and `app-services-smoke.mjs`. When a flow covered here matters again, port it into the current suite instead of reviving the old file.
