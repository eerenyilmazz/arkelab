<div align="center">

<img src="assets/app-icon.png" alt="ArkeLab" width="96" height="96">

# ArkeLab

**A desktop workspace for local projects and real AI agent terminals.**

[![CI](https://github.com/eerenyilmazz/arkelab/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/eerenyilmazz/arkelab/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-0.20.39-d6a584)
![Electron](https://img.shields.io/badge/Electron-41-47848f)
![React](https://img.shields.io/badge/React-19-61dafb)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2022.18-3c873a)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-191918)
![Agents](https://img.shields.io/badge/agents-Claude%20Code%20%7C%20Codex%20%7C%20Gemini%20%7C%20OpenCode-191918)

[Overview](#overview) · [Features](#features) · [Getting started](#getting-started) · [Architecture](#architecture) · [Security](#security-and-privacy) · [Development](#development) · [License](#license)

</div>

---

## Contents

- [Overview](#overview)
- [Principles](#principles)
- [Features](#features)
- [Getting started](#getting-started)
- [Usage](#usage)
- [Agent tools (CLI / MCP)](#agent-tools-cli--mcp)
- [Mobile access](#mobile-access)
- [Architecture](#architecture)
- [Data storage](#data-storage)
- [Security and privacy](#security-and-privacy)
- [Development](#development)
- [Project layout](#project-layout)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)

---

## Overview

ArkeLab is a local desktop application for running day-to-day software work with AI agents. The main way of working with AI is a **real terminal**: Claude Code, Codex, Gemini CLI and OpenCode run in genuine PTY sessions with their own sign-in, approvals and features. Everything around the conversation — files, Git, tasks, previews, approvals, templates, workflows and usage — lives in normal panels next to the terminals.

ArkeLab needs no cloud backend and no ArkeLab account. Projects stay in their own folders, personal state stays on your computer, and remote services (AI providers, Jira, GitHub) are only reached through their own connections.

## Principles

| Principle | What it means in practice |
|---|---|
| Real terminals first | Agents run in their own CLIs; ArkeLab does not imitate them with a chat window. |
| Model-free where possible | Git, tasks, templates, workflows and file operations work without calling a model. |
| Explicit over automatic | Auto-continue, automatic workflow progress, provider switching and retention are off by default. |
| Review before write | File changes, Jira writes, migrations and package applies are shown as a plan with a diff and applied only after approval. |
| Honest numbers | Unknown token usage or prices are never shown as zero; cumulative counters are not double counted. |
| Local by default | Credentials are OS-encrypted; indexes, usage and logs never go into Git. |

## Features

### Terminals and agents
- Real PTY terminal tabs (node-pty + xterm) with themes, splits, pinning, colors and icons.
- Start Claude Code, Codex, Gemini, OpenCode or a plain shell per project.
- A local supervisor keeps terminals alive across window reloads and can keep them running when the app closes.
- Native session resume for providers that support it; scrollback is restored after a restart.
- Optional, limited continue-after-quota that waits for the provider's real reset time.

### Projects
- Link existing folders without moving or changing them, or create a new project from a model-free starter.
- Per-project agent instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) generated from the project definition; your own instructions are always preserved.
- Project definition (`arkelab.project.json`): start/test/build commands, document references and completion criteria.
- Company, template and role catalog: reusable rules, md documents and specialist roles (PM, frontend, backend, QA, reviewer…) that are passed to agents.

### Git
- Status, diff, staging, commit, branch graph and commit details.
- Pull request creation and CI status through the GitHub CLI.
- Separate worktrees for parallel work; known concurrent writers on the same source are blocked.

### Tasks
- Local Kanban board with sprints, story points, burndown, comments and a definition of done (agent finished, tests passed, human reviewed, merged).
- Optional Jira connection: issues sync in; every Jira write (create, transition, edit) is planned, queued and sent explicitly, and an uncertain POST is never blindly retried.
- Commits that contain a card key are noted on the card; work that reaches the main branch moves to review.

### Workflows and automation
- Versioned, model-free workflows: npm scripts, Git steps, task transitions, approvals, notifications and service start/stop.
- Ready-made templates (test & build, daily start, pre-start check, handoff package, usage report…).
- Agents can create and run workflows through the bridge but can never approve a human review or publish.

### Templates and file packages
- Save working code as a **snapshot** or as a **parameterized template** with a generator script that asks for the values later — no model needed.
- Versioned file packages with three-way updates, conflict resolution and rollback.
- Controlled JSON/text migrations and dependency version plans without running installs.

### AI tools
- Skills, hooks and MCP servers, turned on per project or ArkeLab-wide, for Claude, Codex and Gemini.
- Built-in tools (`ponytail`, `i-have-adhd`, `context-mode`) and plugins under `plugins/`.
- Skills can be linked from GitHub, pinned to a commit and a content digest instead of being copied.

### Usage and cost
- Measured token usage per provider, model, project and task.
- API-price equivalent computed with verified standard prices; it is clearly marked as a reference, not a bill.
- Provider limit and quota information when the provider exposes it.

### Local models
- Ollama endpoints for tool-free text requests and local diff review; no files, commands or tools are exposed to the model.

### Nexus
- A canvas workspace with live terminals, a native browser panel, Kanban, drawings, diagrams, Markdown/code studios, memory and a console map.
- Saved layouts, deterministic workflow loops and a user-approved board planner.

### Development servers and preview
- Start and stop `npm` dev servers with logs and a port pre-check.
- A managed loopback API client and a sandboxed live preview that can save PNG feedback into the project.

## Getting started

### Requirements

| | |
|---|---|
| Operating system | Windows 10/11 or macOS |
| Runtime | Node.js **22.18+**, npm, Git |
| Agents (optional) | Any of Claude Code, Codex CLI, Gemini CLI, OpenCode — installed with the official installer and signed in |
| Integrations (optional) | GitHub CLI (`gh`) for PRs, a Jira Cloud API token, Ollama for local models, Tailscale for mobile access |

### Install and run

```powershell
git clone https://github.com/eerenyilmazz/arkelab.git
cd arkelab
npm ci
npm start
```

`npm start` builds the UI with Vite and opens the Electron app. On Windows a prebuilt `node-pty` is used; rebuilding it from source requires the Visual Studio Spectre libraries (`npm run rebuild`).

### Build a package

```powershell
npm run pack
```

Produces an unpacked application under `release/` (for example `release/win-unpacked/ArkeLab Dev.exe`). The package is not signed.

## Usage

1. **Add a project** — link an existing folder or create one from a starter.
2. **Open a terminal** — pick a shell or an agent (Claude, Codex, Gemini, OpenCode) for the project and describe the work in natural language. The project's scope guides are prepared when the agent starts.
3. **Track the work** — the agent claims a task on the board, writes its plan as a comment and moves the card as it goes.
4. **Verify** — use Git, the editor, scripts, services and the preview to check the result. An agent finishing is not the same as tests passing, a human review or a merge; each is tracked separately.
5. **Reuse** — turn repeated work into a workflow or a template so it runs again without a model.

Keyboard: `Ctrl/Cmd+K` opens the command palette, `Esc` closes it.

## Agent tools (CLI / MCP)

Agents started inside ArkeLab can use a project-scoped bridge. Turn on agent tool access in your preferences, then open a new terminal:

```powershell
node $env:ARKELAB_CLI_PATH project.info
node $env:ARKELAB_CLI_PATH tasks.list
node $env:ARKELAB_CLI_PATH mcp
```

| Group | Examples |
|---|---|
| Basic | `project.info`, `tasks.list`, `task.start`, `task.check`, `task.create`, `task.claim`, `task.transition`, `context.search`, `file.read`, `file.write` |
| With explicit permission | `git.status`, `git.diff`, `recipe.plan`, `recipe.run`, `package.plan`, `package.apply`, `extension.*` |
| Workflows and reuse | `routine.list`, `routine.save`, `routine.run`, `reuse.propose`, `reuse.save`, `reuse.export`, `service.*` |

Each terminal gets its own token bound to one project. Arbitrary commands, remote writes and model starts are not exposed; extra permissions only apply to newly opened terminals, and turning a permission off revokes it from existing tokens. Provider global MCP settings are never changed.

## Mobile access

The Expo app in [`apps/mobile`](apps/mobile/README.md) lets you chat with your projects' agents, open terminals, answer approvals and control the computer's screen from your phone. It connects to the desktop over Tailscale; pairing uses a single-use, five-minute QR code and every request is checked against a per-device permission set. See [docs/mobile-access.md](docs/mobile-access.md).

## Architecture

```
┌────────────────────────── Electron ──────────────────────────┐
│ Renderer (React, sandboxed)                                   │
│   terminals · panels · Nexus      ──allowlisted IPC──┐        │
│                                                      ▼        │
│ Main process: Services                                        │
│   projects · tasks · Git · workflows · packages · usage       │
│   integrations (Jira, GitHub) · model endpoints · AI tools    │
│        │                    │                    │            │
│   PTY supervisor      CLI / MCP bridge     Mobile gateway     │
│   (node-pty)          (per-terminal token)  (Tailscale)       │
└───────────────────────────────────────────────────────────────┘
```

- **Renderer:** React 19 with `contextIsolation`, `sandbox` and `nodeIntegration: false`; only the main frame can call the narrow IPC.
- **Services:** one shared layer used by the UI, the CLI/MCP bridge and the mobile gateway, so every entry point has the same boundaries.
- **Supervisor:** an independent local PTY process with ordering, back-pressure and a bounded replay buffer.
- **Storage:** personal JSON state (schema 3) with a single app lock, atomic temp+rename writes and stable UUID relations.

Decision records (ADR-001 … ADR-005) are in [docs/architecture.md](docs/architecture.md).

## Data storage

| Data | Location |
|---|---|
| Code, project definition, decisions, handoff notes | The project folder, by explicit action |
| Profiles, tasks, usage, logs, indexes, journals | Personal app data (`%APPDATA%/ArkeLab-Dev` on Windows) |
| Shareable definitions | A Git catalog you choose |
| Credentials (Jira, GitHub, Tailscale) | OS-encrypted file via Electron `safeStorage` |

Set `ARKELAB_DATA_DIR` to use a different data root. A pre-schema-3 backup is kept before migration, and an older build refuses to open newer data. Backups exclude credentials and raw logs; a restore always creates a new profile with automation turned off.

## Security and privacy

- Shells and agents run with **your OS user's permissions**. Project scopes and file checks are guardrails, not an operating system sandbox.
- File access goes through canonical-root, traversal, symlink, private-root and known-secret checks; the permission filter is applied before search.
- Approvals stay where the provider shows them; ArkeLab never grants session-wide approvals on your behalf.
- The live preview runs in a separate partition without Node or app preload; external navigation, downloads, popups and device permissions are refused.
- Secret redaction covers known patterns only and is not full secret discovery — review what you share.

## Development

| Command | What it does |
|---|---|
| `npm start` | Build the UI and open the Electron app |
| `npm run dev` | UI only in a browser at `127.0.0.1` (local operations need Electron) |
| `npm test` | Check the UI text catalog, then run the Node test suite |
| `npm run verify` | Tests plus a production build |
| `npm run pack` | Build the network component and an unpacked package |
| `npm run i18n:extract` | Move new visible JSX text into `src/locales/en.json` |
| `npm run i18n:check` | Fail if visible JSX text is outside the catalog |
| `npm run live:install` | macOS: install a Dock launcher that runs ArkeLab from this folder |

Visible UI text is never written inline: it lives in `src/locales/en.json` and is referenced with `msg("m_…")`. Run `npm run i18n:extract` after adding UI text.

The test suite uses `node --test` and covers services, bridge permissions, Git, Jira outbox, workflows, packages, migrations, terminal behavior and mobile access. Files named `*-smoke.mjs` drive the real Electron app and are run separately.

## Project layout

```
electron/          Main process: services, supervisor, bridge, integrations, agent guides
src/               Renderer: React UI, terminal workspace, Nexus, i18n catalog
apps/mobile/       Expo iOS/Android client
native/tailnet/    Go network component (Tailscale tsnet) for mobile access
plugins/           Optional skill/document plugins (off by default)
scripts/           Build, packaging, icon and i18n tooling
tests/             Unit and integration tests, Electron smoke tests
docs/              Architecture and mobile access documentation
```

## Troubleshooting

| Symptom | What to check |
|---|---|
| A terminal does not start | Is the provider CLI installed and on `PATH`? Open it once outside ArkeLab to complete its sign-in. |
| `node-pty` fails to load after an Electron upgrade | Run `npm run rebuild`. |
| Agent tools say the token is not recognized | The app restarted; open a new terminal so it gets a fresh token. |
| Jira writes stay queued | Open the Jira queue on the board; sends are explicit and an uncertain result needs a manual check. |
| The phone cannot connect | See the troubleshooting table in [docs/mobile-access.md](docs/mobile-access.md). |

## Documentation

- [Architecture and decision records](docs/architecture.md)
- [Mobile access](docs/mobile-access.md)
- [Roadmap](docs/roadmap.md)
- [Agent and contributor rules](AGENTS.md)
- [Mobile app](apps/mobile/README.md)
- [Design system](DESIGN.md)
- [Plugins](plugins/README.md)

## License

Copyright (c) 2026 Eren Yılmaz. All rights reserved. The source code is publicly visible for evaluation and reference only; see [LICENSE](LICENSE). Third-party components keep their own licences.
