// @ts-check
// Pure rules for the project definition (arkelab.project.json) and the files generated from it.

const DEFINITION_FILE = "arkelab.project.json";
const SCOPE_FILE = "arkelab-scope.md";
const CONTEXT_FILE = "arkelab-context.md";
const SCHEMA = 1;
const COMMAND_ROLES = ["start", "test", "build"];
const TASK_SOURCES = ["local", "jira", "mixed"];
const PROVIDERS = ["codex", "claude", "gemini", "all"];
const DONE_CRITERIA_LIMIT = 6000;
const SCOPE_LIST_LIMIT = 20;
const SCOPE_PATH_LIMIT = 200;
const CONTEXT_START = "<!-- arkelab:context:start -->";
const CONTEXT_END = "<!-- arkelab:context:end -->";
const INSTRUCTION_FILES = { codex: "AGENTS.md", claude: "CLAUDE.md", gemini: "GEMINI.md" };

/** @param {any} current */
function assertSupportedSchema(current) {
  if (current && current.schema !== SCHEMA) throw Error("Project definition schema not supported");
}

/** Commands may only point at existing npm scripts. @param {any} values @param {Record<string, unknown>} scripts */
function buildCommands(values, scripts) {
  /** @type {Record<string, { type: string, name: string }>} */
  const commands = {};
  for (const key of COMMAND_ROLES) {
    const script = values.commands?.[key];
    if (script) {
      if (typeof scripts[script] !== "string") throw Error("Npm script not found: " + script);
      commands[key] = { type: "npm-script", name: script };
    }
  }
  return commands;
}

/** @param {unknown} p */
const isRelativeScopePath = (p) => typeof p === "string" && p.length <= SCOPE_PATH_LIMIT && !/^(?:[a-zA-Z]:|\/|\\)/.test(p) && !p.split(/[\\/]/).includes("..");

/** @param {any} values @returns {{ documents: string[], paths: string[] }} */
function validateScope(values) {
  if (typeof values.doneCriteria !== "string" || values.doneCriteria.length > DONE_CRITERIA_LIMIT || !TASK_SOURCES.includes(values.taskSource))
    throw Error("Invalid completion criteria or task source");
  const documents = values.documents || [];
  const paths = values.paths || [];
  if (![documents, paths].every((list) => Array.isArray(list) && list.length <= SCOPE_LIST_LIMIT && list.every(isRelativeScopePath)))
    throw Error("The project scope must contain relative paths");
  return { documents, paths };
}

/** @param {Record<string, { version: string, hash: string }> | undefined} pins */
const knowledgePins = (pins) => Object.entries(pins || {}).map(([id, pin]) => ({ id, version: pin.version, hash: pin.hash }));

/**
 * @param {any} current the existing definition or null
 * @param {{ commands: object, paths: string[], documents: string[], pins: object[], taskSource: string, doneCriteria: string }} input
 */
function buildDefinition(current, { commands, paths, documents, pins, taskSource, doneCriteria }) {
  return {
    ...current,
    schema: SCHEMA,
    commands,
    scope: { paths, enforcement: "advisory" },
    documents,
    knowledgePins: pins,
    taskSource,
    automation: { autoStart: false, continueOnQuota: false },
    doneCriteria,
  };
}

/** @param {unknown} provider */
function assertProvider(provider) {
  if (!PROVIDERS.includes(/** @type {string} */ (provider))) throw Error("Instruction adapter not supported");
}

/** @param {string} provider @returns {Array<"codex" | "claude" | "gemini">} */
const selectedProviders = (provider) => (provider === "all" ? ["codex", "claude", "gemini"] : [/** @type {any} */ (provider)]);

/** The instruction file of a single provider. @param {"codex" | "claude" | "gemini"} provider */
const instructionFile = (provider) => INSTRUCTION_FILES[provider];

/** The other instruction file whose ArkeLab block must be removed, or null. @param {string} provider */
const otherInstructionFile = (provider) => (provider === "all" || provider === "gemini" ? null : provider === "codex" ? "CLAUDE.md" : "AGENTS.md");

/**
 * Removes the ArkeLab block from a file's content; null when there is no block.
 * @param {string | null} content
 */
function withoutContextBlock(content) {
  if (!(content?.includes(CONTEXT_START) || content?.includes(CONTEXT_END))) return null;
  const text = /** @type {string} */ (content);
  if (text.split(CONTEXT_START).length !== 2 || text.split(CONTEXT_END).length !== 2 || text.indexOf(CONTEXT_END) < text.indexOf(CONTEXT_START))
    throw Error("The ArkeLab section in the other provider file is ambiguous");
  return text.slice(0, text.indexOf(CONTEXT_START)) + text.slice(text.indexOf(CONTEXT_END) + CONTEXT_END.length);
}

/**
 * @param {{ commands: Record<string, { name: string }>, documents: string[], paths: string[], toolGuide: string, doneCriteria: string, pins: Array<{ id: string, version: string }> }} input
 */
function contextMarkdown({ commands, documents, paths, toolGuide, doneCriteria, pins }) {
  return [
    "# ArkeLab project work definition",
    "",
    "Source: arkelab.project.json. Scope paths are a guide; they are not an OS access restriction.",
    "",
    "## Commands",
    ...Object.entries(commands).map(([role, command]) => `- ${role}: npm run ${command.name}`),
    "",
    "## Document references",
    ...documents.map((d) => "- " + d),
    "",
    "## Folders to work in (guide)",
    ...paths.map((p) => "- " + p),
    "",
    "ArkeLab company, role and tool guide: arkelab-scope.md",
    toolGuide,
    "",
    "## Completion criteria",
    doneCriteria || "Not specified",
    "",
    "## Packages",
    ...pins.map((p) => `- ${p.id} @ ${p.version}`),
    "",
  ].join("\n");
}

module.exports = {
  DEFINITION_FILE,
  SCOPE_FILE,
  CONTEXT_FILE,
  assertSupportedSchema,
  buildCommands,
  validateScope,
  knowledgePins,
  buildDefinition,
  assertProvider,
  selectedProviders,
  instructionFile,
  otherInstructionFile,
  withoutContextBlock,
  contextMarkdown,
};
