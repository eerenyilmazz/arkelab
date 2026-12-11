/* ArkeLab startup instructions for the provider-specific project files. */
const start = "<!-- arkelab:context:start -->",
  end = "<!-- arkelab:context:end -->";
const readLine = "Before doing project work, read the relevant sections of arkelab-context.md for required task and verification steps. Open only the skill or reference needed for the current task; use arkelab-scope.md to find enabled project tools.";
const outputLine = "Keep replies and tool output concise. If RTK is installed, use rtk test for verbose test runs; inspect the original output when a summary misses evidence. For architecture questions, query an existing local graphify-out/graph.json with graphify query --budget 350 before broad searches; verify the relevant source.";
function build(s, projectId, provider) {
  const scope = require("./scope-notes.cjs");
  const rules = provider === "codex"
    ? scope.toolRules(s, projectId, false).trim()
    : scope.startupRules(s, projectId);
  return [start, readLine, outputLine, rules, end].filter(Boolean).join("\n\n");
}
// If the content has the block it replaces it, otherwise it appends at the end; errors on ambiguous markers.
function replace(content, block) {
  let after = content || "";
  if (after.includes(start) || after.includes(end)) {
    if (after.split(start).length !== 2 || after.split(end).length !== 2 || after.indexOf(end) < after.indexOf(start))
      throw Error("The ArkeLab instruction section is ambiguous; review the file manually");
    return after.slice(0, after.indexOf(start)) + block + after.slice(after.indexOf(end) + end.length);
  }
  return after + (after && !after.endsWith("\n") ? "\n" : "") + "\n" + block + "\n";
}
const has = (content) => Boolean(content && content.includes(start));
module.exports = { start, end, build, replace, has };
