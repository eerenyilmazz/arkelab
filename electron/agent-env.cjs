// When ArkeLab itself is started from inside an agent CLI (for example a Claude Code session running `npm start`),
// that session's markers and tokens would otherwise reach every terminal and make nested CLIs act as child sessions.
const SESSION_MARKERS = [
  /^CLAUDECODE$/,
  /^CLAUDE_CODE_(ENTRYPOINT|EXECPATH|SESSION_ID|SESSION_ATTENDED|CHILD_SESSION|SSE_PORT|MESSAGING_SOCKET|MESSAGING_TOKEN)$/,
  /^CLAUDE_(PID|EFFORT)$/,
  /^AI_AGENT$/,
  /^CODEX_(THREAD_ID|SANDBOX|SANDBOX_NETWORK_DISABLED)$/,
  /^ARKELAB_(ENDPOINT|ENDPOINT_FILE|TOKEN|PROJECT_ID|CLI_PATH|ROLE_ID)$/,
];
function isSessionMarker(name) {
  return SESSION_MARKERS.some((pattern) => pattern.test(name));
}
function stripInheritedAgentSession(env = process.env) {
  const removed = [];
  for (const name of Object.keys(env)) if (isSessionMarker(name)) {
    delete env[name];
    removed.push(name);
  }
  return removed;
}
module.exports = { isSessionMarker, stripInheritedAgentSession };
