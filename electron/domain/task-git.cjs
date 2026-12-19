// @ts-nocheck
// Board ↔ Git rules: issue keys in commits and branch names, and the suggested branch name. Moved verbatim from task-git.cjs.

const keyPattern = /\b([A-Za-z][A-Za-z0-9]{0,9}-\d+)\b/g;
const automationActor = "git (automatic)";
const startable = ["todo", "triage", "ready", "blocked"];
// The board path walked when Git signals that work started.
const progressPath = { todo: ["ready", "in_progress"], triage: ["ready", "in_progress"], ready: ["in_progress"], blocked: ["in_progress"] };

function keysIn(text, known) {
  const found = new Set();
  for (const [, key] of String(text).matchAll(keyPattern)) if (known.has(key.toUpperCase())) found.add(key.toUpperCase());
  return found;
}
// Jira cards are found by their Jira issue key (PROJ-123); local cards by their board key.
function cardKey(task) {
  if (task?.source === "jira" && typeof task.remoteId === "string" && task.remoteId.includes(":"))
    return task.remoteId.slice(task.remoteId.indexOf(":") + 1);
  return typeof task?.key === "string" ? task.key : null;
}
function branchSlug(task) {
  const slug = String(task.localTitle || task.title || "")
    .replace(/^[A-Z][A-Z0-9_]*-\d+ · /, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return cardKey(task).toLowerCase() + (slug ? "-" + slug : "");
}

module.exports = { keysIn, cardKey, branchSlug, automationActor, startable, progressPath };
