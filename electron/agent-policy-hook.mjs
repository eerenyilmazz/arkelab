// Claude Code PreToolUse hook that ArkeLab writes into a project's .claude/settings.local.json (ADR-006).
// It runs the vendored AGT hook only when ArkeLab started the session and passed its own policy and
// audit paths. A session started outside ArkeLab gets no decision here, so the hook never falls back
// to AGT's global ~/.claude/agt files.
if (process.env.AGT_CLAUDE_POLICY_PATH && process.env.AGT_CLAUDE_AUDIT_PATH) {
  try {
    await import("../vendor/agt-claude-code/hooks/pre-tool-use.mjs");
  } catch (error) {
    // A hook that cannot load must block, not fail open: Claude Code only blocks on exit code 2.
    process.stderr.write(`ArkeLab agent tool policy could not load, so the tool call was denied: ${error?.message || error}\n`);
    process.exit(2);
  }
}
