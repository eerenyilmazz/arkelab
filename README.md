# ArkeLab

A desktop workspace for local projects and real AI agent terminals (Claude Code, Codex, Gemini, OpenCode). Talk to agents in real terminals; manage files, Git, tasks, previews, approvals, templates and usage in normal panels around them.

This is a single-user build: there are no team accounts, sign-in screen, profile branches or self-update from a shared repository.

## Requirements

- Node.js 22.18+, npm and Git
- Provider CLIs (Claude Code, Codex, Gemini, OpenCode) installed with their official installers and signed in the normal way
- Windows or macOS

## Run

```powershell
npm ci
npm start
```

| Command | What it does |
|---|---|
| `npm start` | Builds the UI and opens the Electron app |
| `npm run dev` | UI only in a browser (local operations need Electron) |
| `npm test` | Runs the test suite |
| `npm run verify` | Tests + production build |
| `npm run pack` | Builds an unpacked Windows/macOS package under `release/` |

## Features

- **Terminals and agents:** real PTY terminal tabs, themes, splits, restore after restart; start Claude/Codex/Gemini/OpenCode or a plain shell per project.
- **Projects:** link existing folders without moving them; per-project agent instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) are generated on demand.
- **Git:** status, diff, staging, commits, branch graph, PRs via GitHub CLI.
- **Tasks:** local Kanban board with sprints; optional Jira connection (every Jira write is planned and reviewed first).
- **Workflows:** reusable, versioned, model-free step sequences (npm scripts, Git steps, approvals).
- **Templates and file packages:** save working code as a snapshot or a parameterized generator and reuse it.
- **AI tools:** skills, hooks and MCP servers, turned on per project or app-wide.
- **Usage:** measured token usage and its API-price equivalent per provider and model.
- **Local models:** Ollama endpoints for tool-free requests and diff review.
- **Nexus:** a canvas workspace with terminals, browser, Kanban, drawings, diagrams and documents.
- **Mobile:** control agents from your phone over Tailscale ([docs/mobile-access.md](docs/mobile-access.md)).

## Data and permissions

The default data root is `%APPDATA%/ArkeLab-Dev` (Windows) or the platform equivalent; set `ARKELAB_DATA_DIR` to use another one. Credentials are stored encrypted with the OS keychain (Electron safeStorage). Indexes, usage and logs are personal and never go into Git. Shells and agents run with your OS user's permissions; scope checks are not an OS sandbox.

Auto-continue, automatic workflow progress, retention and CLI/MCP access are off by default. Unknown usage is never shown as zero.

## CLI / MCP

Turn on project tool access in your preferences, then start a new terminal:

```powershell
node $env:ARKELAB_CLI_PATH project.info
node $env:ARKELAB_CLI_PATH tasks.list
node $env:ARKELAB_CLI_PATH mcp
```

Extra Git read, recipe and package permissions are granted to a new token by explicit choice. Arbitrary commands, remote writes and model starts are not open to the bridge. Provider global MCP settings are never changed.

## Documentation

- [Architecture and decision records](docs/architecture.md)
- [Mobile access](docs/mobile-access.md)
- [Design system](DESIGN.md)
- [Plugins](plugins/README.md)
