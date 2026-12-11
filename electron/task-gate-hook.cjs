// Decides whether an agent tool call changes the project, for the task gate hook.
// Read-only work (search, status, board commands) stays open so an agent can open its own task.
const writeTools = new Set([
  "Edit", "Write", "MultiEdit", "NotebookEdit",
  "write_file", "replace", "apply_patch", "edit_file",
]);
const shellTools = new Set(["Bash", "PowerShell", "run_shell_command", "shell", "local_shell", "shell_command"]);

const readOnlyCommands = new Set([
  "cd", "ls", "dir", "cat", "head", "tail", "wc", "grep", "rg", "find", "pwd", "echo", "which", "sleep",
  "sort", "uniq", "cut", "tr", "diff", "stat", "file", "type", "tree", "date", "env", "printenv",
  "get-childitem", "get-content", "select-string", "get-location", "test-path",
]);
const readOnlyGit = new Set([
  "status", "diff", "log", "show", "branch", "rev-parse", "fetch", "remote", "ls-files",
  "blame", "describe", "shortlog", "config", "ls-remote", "cat-file", "rev-list",
]);
const readOnlyGh = new Set(["view", "list", "status", "checks", "diff"]);
const verifyNpm = new Set(["test", "build"]);

function segmentReadOnly(segment) {
  const text = segment.trim().replace(/^\(+|\)+$/g, "").trim();
  if (!text) return true;
  // ArkeLab's own board/task commands must always work.
  if (/^(?:node\s+)?["']?(?:\$ARKELAB_CLI_PATH|\$env:ARKELAB_CLI_PATH|%ARKELAB_CLI_PATH%)["']?(?:\s|$)/i.test(text)) return true;
  if (/^&\s*node\s+["']?\$env:ARKELAB_CLI_PATH/i.test(text)) return true;
  const words = text.match(/"[^"]*"|'[^']*'|\S+/g) || [];
  // Assignments like VAR=x cmd are not worth parsing: treat as a write.
  const first = (words[0] || "").replace(/^["']|["']$/g, "").toLowerCase();
  if (first === "git") {
    const sub = words.slice(1).find((w) => !w.startsWith("-") && !/^["']?-c["']?$/.test(w));
    if (sub === "worktree") return words[2] === "list";
    if (sub === "config") return !words.some((w) => /^--(set|unset|add|replace|edit)/.test(w)) && words.length <= 4;
    return readOnlyGit.has(sub);
  }
  if (first === "gh") return readOnlyGh.has(words[2]) || (words[1] === "auth" && words[2] === "status");
  if (first === "npm") return words[1] === "run" && verifyNpm.has(words[2]);
  if (first === "node") return /^["']?--test\b|\.test\.mjs|--check\b/.test(words.slice(1).join(" "));
  return readOnlyCommands.has(first);
}

function shellReadOnly(command) {
  if (typeof command !== "string") command = Array.isArray(command) ? command.join(" ") : "";
  // Redirections, here-docs and in-place edits change files.
  if (/(^|[^<>=-])>{1,2}(?!&)|\btee\b|\bsed\b[^|;&]*\s-i|\bSet-Content\b|\bOut-File\b|\bAdd-Content\b/i.test(command.replace(/2>\s*(\/dev\/null|\$null|&1)/g, "")))
    return false;
  return command.split(/&&|\|\||;|\n|\|/).every(segmentReadOnly);
}

// Returns true when the call changes files or runs something that can.
function isMutating(call) {
  const name = call?.tool_name || call?.toolName || call?.name || "";
  const input = call?.tool_input || call?.toolInput || call?.input || call?.arguments || {};
  if (writeTools.has(name)) return true;
  if (shellTools.has(name)) return !shellReadOnly(input.command ?? input.cmd ?? input.script);
  return false;
}

module.exports = { isMutating, shellReadOnly };
