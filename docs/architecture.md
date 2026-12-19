# Architecture and decision records

A single local desktop product; logical services are not split into microservices.

## ADR-001 — Electron, React, node-pty and xterm

Electron was chosen for the existing Node environment and Windows ConPTY/native CLI compatibility. Tauri offers a smaller distribution, but the extra verification cost of a Rust PTY bridge was not preferred. The cost is Electron's distribution/memory size. React wraps the real xterm terminal.

The renderer uses sandbox, contextIsolation and nodeIntegration=false; the narrow IPC is only open to the main frame. Shell/agent child processes run with the OS user's permissions; the renderer sandbox is not a command sandbox.

## ADR-002 — Shared local services

UI → allowlisted IPC → Services. CLI/MCP use the same project boundaries and explicit permission groups; arbitrary commands, remote writes and model starts are not open to the bridge. Git works with argument arrays.

Boundaries: Desktop UI; Services/project-tools; supervisor; agents/codex-rpc; model-endpoints; workflow-engine; file-packages/file-transactions; integrations/jira-outbox; profiles/storage; usage ledger.

Codex uses native thread/turn/item and approvals bound to the full operation/hash; there is no session-wide grant. Unknown capabilities are refused. CLI approvals stay in the terminal. Ollama is a plain text request only; it has no file/command tools.

## ADR-003 — Personal JSON, schema 3

A single app lock per data root, temp+rename saves in the main process, UUID relations. The profile record is separate from code. A pre-v3 backup is kept before the first schema 3 write; an old binary refuses the new schema. A separate build uses separate data. Multi-process writes to the same data are not supported.

Index/log are separate files. Scanning is limited to 3,000 files/10,000 entries/8MB of text and reports truncation. Hash/index run in a worker thread; if the source root changes the result is discarded. SQLite/FTS is not used yet; the need for scale is evaluated by measurement.

## ADR-004 — Process lifecycle

An independent local PTY supervisor connects with an access key. Live reconnect, scrollback and native session resume are separate. There is ordering/back-pressure, a 200,000-character replay and a 3,000-line xterm limit. The default close stops its own process tree; keep-alive is an explicit choice. An OS restart does not continue live processes.

The limits of CLI/agent, recipe, service and model are separate. CPU/RAM observation is not an OS quota. Known concurrent agent writers on the same/nested source roots are blocked; separate worktrees are supported. There is no OS lock against unknown external writers.

## Data and access

Workspace → Project; the physical path is independent of the organization. Task, Session, Run, Workflow, Approval, Package/version/pin, UsageEvent and IntegrationConnection are related by stable IDs. Agent finished, test, human review and merge are separate.

| Data | Location |
|---|---|
| Code, project definition, decisions/handoff | Project folder, by explicit action |
| Profile mappings, usage/quota/log/index/journal | Personal app data |
| Shareable definitions | Selected Git catalog |
| Credentials | OS-encrypted file via safeStorage |

File access goes through canonical root, traversal/symlink/private-root/known-secret checks. The permission filter is applied before search. Secret redaction is not full secret discovery. Backups contain no credentials/raw logs; a restore starts with a new profile and automation turned off. The catalog allowlist excludes personal data types.

## Versioned contracts

- File package: arkelab-file-package schema 1; id/semver, starter/feature, a bounded parameter schema/text files/pinned dependencies. Hooks/commands/MCP are not run. The Node HTTP starter has a real model-free contract test.
- Plan: private record, TTL, source hashes, explicit acceptance. Multi-file writes are not atomic; there is a pre-write journal and before/after hash-checked recovery/rollback.
- Git catalog: fetch only downloads suggestions and runs no hooks; separate acceptance, shared base/personal/incoming merge and pin protection.
- Workflow: recipe/agent/condition/wait/review. Automatic progress never passes a human decision; an uncertain dispatch is not repeated after a restart.
- Quota: off by default, bounded retry/polling and a final source check; cancellation applies after every await.
- Jira: plan → persistent outbox → explicit POST. A lost reply is uncertain; read-only reconciliation with a marker, no blind POST retry.
- MCP: a stdio JSON-RPC subset, protocol 2025-06-18; unknown methods error.
- Preview: a separate ephemeral partition, managed loopback origin; no Node/app preload, external network/permissions/downloads/popups are refused. Port-PID ownership is not discovered.

## Self-development

The source is found automatically; experiments use a separate worktree/package/data. An EXE/ASAR hash record and a test/review statement are required before selection. The personal launcher reads the selection on every start; rollback goes back to the old build's separate data. The EXE/ASAR check is not supply-chain evidence for every DLL.

## ADR-005 — Mobile control, profile-bound pairing

The mobile client never connects directly to a terminal or the supervisor socket. Each ArkeLab profile keeps its device list in its own local state, and a device is only registered with a short-lived QR secret produced by an explicit desktop pairing. The device access key is given to the client only once when pairing completes; only its hash is kept in the profile state. Devices get a separate subset of the `read`, `start`, `interact`, `stop` and `respond` permissions; profile switching, file access and Git publishing are not in the mobile protocol. The `start` and `interact` permissions cover opening a new terminal (shell) or agent and writing to open terminals, as on the desktop; agent CLIs running inside a shell are recognized by the process scan used in terminal restore.

This layer opens no network listener. A LAN or VPN transport is added separately by explicit user choice and must pass every request through this profile-bound authorization. So there is no hidden local HTTP server reachable while the app is closed. The computer running the agent must be on; running agents on a remote, powered-off machine needs a separate always-on host.

Mobile transport goes through a transport-independent gateway that only calls the `status.read`, `agent.start`, `session.write`, `agent.stop` and `approval.respond` contract. Shell, Codex, Claude, Gemini and OpenCode local sessions are managed through the same status/start/input/stop contract; Codex app-server approvals can also be answered with a structured `approval.respond`. The status reply contains no terminal buffers, file paths, environment variables or task texts. The transport layer gets no direct access to `Services`, the PTY or the supervisor.

The first transport option is an explicitly chosen local HTTP adapter that requires the Tailscale client on the computer and takes only its own Tailscale IPv4/IPv6 address from its `status --json` output. The UI does not accept a manual IP; if Tailscale is not installed and connected, no listener opens. On macOS the client on PATH is checked; on Windows PATH plus the standard `Program Files\\Tailscale\\tailscale.exe` locations. Installation/UAC and Tailscale account sign-in are the explicit approval of the OS owner. Traffic stays inside the Tailscale/WireGuard tunnel; ArkeLab does not listen on a random LAN address and the transport stops when the app closes or the profile changes. The client token is still verified against the profile-device permission on every request.

## ADR-006 — Governing agents' own tool calls with AGT hooks

Status: accepted · Date: 2026-12-13 · Off by default (Preferences → Agent tool policy)

**Context.** ArkeLab governs what reaches its own bridge (`file.write`, `git.*`, `task.*`), but agents run their own shell, file and web tools with the OS user's permissions (ADR-001). Without a check on those calls, routine work cannot safely be left to run without approvals. Microsoft's Agent Governance Toolkit (AGT, MIT) ships a Claude Code `PreToolUse` hook that returns allow, ask or deny from a JSON policy and writes a hash-chained audit log.

**Decision.** Claude terminals that ArkeLab starts can run the AGT hook, behind a setting that is off by default:
- The hook entry is written to the project's personal `.claude/settings.local.json` through the ai-tools plan/apply flow (fingerprint check, backup) when a Claude terminal opens, and removed through the same flow when the setting is turned off. The entry holds this machine's install path, so it never goes into the shared `.claude/settings.json`: in a Git project the local file is refused if tracked and otherwise kept out of commits through the repository's own `.git/info/exclude`. An entry an earlier build left in `.claude/settings.json` is removed. Nothing is installed as a global plugin.
- ArkeLab passes `AGT_CLAUDE_POLICY_PATH` (its own policy, `electron/agent-policy.json`) and `AGT_CLAUDE_AUDIT_PATH` (ArkeLab data folder, `agent-policy/<project>.audit.json`) in the terminal environment. AGT's global `~/.claude/agt` defaults are never used: ArkeLab's wrapper (`electron/agent-policy-hook.mjs`) does nothing when those variables are missing, for example in a Claude session started outside ArkeLab.
- ArkeLab's policy adds PowerShell and cmd rules for Windows.
- ArkeLab's fingerprint-bound plan/apply and human approvals stay; AGT does not replace them.
- The AI tools page shows allow / ask / deny counts per project from the audit log, the basis for a later "work finished without approvals" metric. The log holds time, tool, decision and chain hash, not the command itself.

**Source and pinning.** The hook is vendored, not a git dependency: it lives in a subfolder of the AGT monorepo, which npm cannot install from git. `vendor/agt-claude-code` holds the hook and its `lib` files unmodified from commit `b9a7b08e` (2026-11-11) with `LICENSE`, `NOTICE` and `SOURCE.md`. The npm release `5.0.0` of the plugin is not used; the pinned commit includes later upstream fixes (#4202). The only package dependency is `@microsoft/agent-governance-sdk` pinned to `5.0.0` with upstream's `js-yaml` override; the packaged app ships the hook, policy, vendored code and these modules as unpacked resources, because the hook runs in its own Node process.

**Options.** Do nothing: agents keep unrestricted OS-level tools. Write our own hooks: same result, more code to maintain. AGT SDK in-process: not needed, the hook boundary is enough. Git dependency: not installable from a monorepo subfolder.

**Consequences.** About 0.15 s per governed tool call (one Node process each). Sessions already running keep the environment and hooks they started with.

**Risk.** Medium: a pinned third-party hook decides on tool calls, so every upgrade reruns `tests/agent-policy-cases.test.mjs` before adoption. Rollback: turn the setting off; the hook entry is removed and nothing else changes.

**Next steps.** Codex, Gemini CLI and OpenCode are not covered yet: test AGT's Codex and OpenCode packages, decide whether to contribute a Gemini CLI package.

## Migration contract addendum

The JSON/text schema 1 adapter only produces a reviewed file plan. JSON uses add/assert/set/remove/rename with the expected old value; text uses exact match/count and a 256KB output limit per step. The migration version/hash and the result hashes are recorded in arkelab.migrations.json. Reapplying never overwrites a personal change; rollback goes through the shared journal/rollback ledger. The dependency version plan uses a separate kind; it does no install/lock/lifecycle operation. CLI/MCP plans need an explicit packages permission and a separate token-bound apply.

Visible JSX text is kept in a central catalog (`src/locales/en.json`); source enum/IPC fields stay outside the catalog. AST extraction/check is a development tool; the Babel parser is not a production runtime dependency.

## ADR-007 — Layered services instead of prototype mixins

Today `Services` is assembled from about 30 modules with `Object.assign(Services.prototype, …)`. Every module shares `this.data` and can call any other method, so dependencies are implicit and a module cannot be tested on its own.

Target layout, reached step by step (strangler pattern), never as a rewrite:

- `electron/domain/` — pure rules (task board, branch names, policy evaluation). No Electron, `fs`, `child_process` or network.
- `electron/application/` — use cases. Dependencies come in through the constructor (`new TaskService({ store, git, clock })`).
- `electron/infrastructure/` — JSON store, Git, PTY, GitHub, Jira, file system.
- `Services` stays as a thin facade that delegates to the new services, so IPC, the CLI/MCP bridge and the mobile gateway keep the same contract.

Dependencies point inward only: infrastructure → application → domain. A module moves only together with tests that pin its current behavior. JavaScript stays; type safety comes from `// @ts-check` and JSDoc, not a TypeScript rewrite.
