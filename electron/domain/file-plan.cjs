// @ts-check
// Pure rules for reviewed file plans: limits, conflict resolution and JSON validity.

const MAX_EFFECTS = 1000;
const MAX_FILE_BYTES = 256000;
const MAX_PLAN_BYTES = 32 * 1024 * 1024;
const CONFLICT_MARKER = /^(<<<<<<<|\|\|\|\|\|\|\||=======|>>>>>>>)/m;

/** @param {unknown} effects */
function assertEffectCount(effects) {
  if (!Array.isArray(effects) || !effects.length || effects.length > MAX_EFFECTS) throw Error("The file plan must have 1–1000 effects");
}

/** @param {unknown} after @param {string} message */
function assertContent(after, message) {
  if (after !== null && (typeof after !== "string" || Buffer.byteLength(after) > MAX_FILE_BYTES)) throw Error(message);
}

/** @param {number} size */
function assertPlanSize(size) {
  if (size > MAX_PLAN_BYTES) throw Error("The file plan exceeds the total limit");
}

/** The content to write for a planned file; a conflict needs an explicit choice. @param {any} f @param {Record<string, any>} resolutions */
function resolvedContent(f, resolutions) {
  if (!f.conflict) return f.after;
  const choice = resolutions[f.path];
  if (choice?.mode === "local") return f.before;
  if (choice?.mode === "incoming") return f.incoming;
  if (choice?.mode === "manual" && typeof choice.content === "string" && !CONFLICT_MARKER.test(choice.content)) return choice.content;
  throw Error(f.path + " conflict needs an explicit resolution");
}

/** Changed JSON files must parse, except when undoing. @param {Array<{ path: string, before: string | null, after: string | null }>} changes @param {any} source */
function assertJsonChanges(changes, source) {
  if (source?.kind === "rollback") return;
  for (const c of changes) if (c.path.endsWith(".json") && c.after !== null && c.after !== c.before) JSON.parse(c.after);
}

/** Case-insensitive on Windows. @param {string} file @param {string} platform */
const planKey = (file, platform) => (platform === "win32" ? file.toLowerCase() : file);

module.exports = { assertEffectCount, assertContent, assertPlanSize, resolvedContent, assertJsonChanges, planKey };
