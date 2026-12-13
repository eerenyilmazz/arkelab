# Vendored: AGT Claude Code PreToolUse hook

- Upstream: https://github.com/microsoft/agent-governance-toolkit, folder `agent-governance-claude-code`
- Commit: `b9a7b08e871046ed60e69d4463e7e7e703e56bf8` (2026-11-11, `main`)
- License: MIT (`LICENSE`); upstream repository notices in `NOTICE`
- Copied unmodified: `hooks/common.mjs`, `hooks/pre-tool-use.mjs`, `lib/*.mjs`, `config/default-policy.json`, `package.json`
- Not copied: session-start and prompt hooks, MCP server, slash commands, upstream tests
- Runtime dependency: `@microsoft/agent-governance-sdk` 5.0.0, pinned in ArkeLab's `package.json` (with upstream's `js-yaml` 4.3.2 override)

Do not edit these files. To upgrade, copy the same files from a reviewed upstream commit, update this note
and ADR-006, and run `node --test tests/agent-policy-*.test.mjs` before adopting it.
