// @ts-check
const d = require("../domain/project-definition.cjs");

/** Reads the project definition and plans the definition and agent instruction files; nothing is written here. */
class ProjectDefinitionService {
  /**
   * @param {{
   *   projects: { get: (id: string) => Record<string, any> },
   *   files: {
   *     optional: (projectId: string, path: string) => { path: string, content: string | null, hash: string | null },
   *     read: (projectId: string, path: string) => unknown,
   *   },
   *   scripts: (projectId: string) => Record<string, unknown>,
   *   guidance: {
   *     scopeMarkdown: (projectId: string) => string,
   *     agentEffects: (projectId: string) => object[],
   *     toolGuide: (projectId: string) => string,
   *     agentBlock: (projectId: string, provider: string) => string,
   *     replaceBlock: (content: string | null, block: string) => string,
   *   },
   *   plan: (projectId: string, effects: object[], source: object) => unknown,
   * }} deps
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** @param {string} projectId */
  read(projectId) {
    const file = this.deps.files.optional(projectId, d.DEFINITION_FILE);
    return { ...file, definition: file.content ? JSON.parse(file.content) : null };
  }

  /** @param {string} projectId @param {any} values @param {string} [provider] */
  plan(projectId, values, provider) {
    const { projects, files, scripts, guidance, plan } = this.deps;
    const project = projects.get(projectId);
    const current = this.read(projectId);
    d.assertSupportedSchema(current.definition);
    const commands = d.buildCommands(values, scripts(projectId));
    const { documents, paths } = d.validateScope(values);
    for (const doc of documents) files.read(projectId, doc);
    const pins = d.knowledgePins(project.pins);
    const definition = d.buildDefinition(current.definition, { commands, paths, documents, pins, taskSource: values.taskSource, doneCriteria: values.doneCriteria });
    /** @type {object[]} */
    const effects = [
      { path: d.SCOPE_FILE, after: guidance.scopeMarkdown(projectId), expectedHash: files.optional(projectId, d.SCOPE_FILE).hash },
      { path: d.DEFINITION_FILE, after: JSON.stringify(definition, null, 2), expectedHash: current.hash },
    ];
    if (provider) effects.push(...this.instructionEffects(projectId, provider, { commands, documents, paths, pins, doneCriteria: values.doneCriteria }));
    return plan(projectId, effects, { kind: "project-definition", provider: provider || null });
  }

  /**
   * @param {string} projectId @param {string} provider
   * @param {{ commands: Record<string, { name: string }>, documents: string[], paths: string[], pins: Array<{ id: string, version: string }>, doneCriteria: string }} input
   */
  instructionEffects(projectId, provider, input) {
    const { files, guidance } = this.deps;
    d.assertProvider(provider);
    /** @type {object[]} */
    const effects = [...guidance.agentEffects(projectId)];
    const context = files.optional(projectId, d.CONTEXT_FILE);
    effects.push({ path: d.CONTEXT_FILE, after: d.contextMarkdown({ ...input, toolGuide: guidance.toolGuide(projectId) }), expectedHash: context.hash });
    for (const selected of d.selectedProviders(provider)) {
      const file = files.optional(projectId, d.instructionFile(selected));
      const after = guidance.replaceBlock(file.content, guidance.agentBlock(projectId, selected));
      effects.push({ path: file.path, after, expectedHash: file.hash });
    }
    const otherName = d.otherInstructionFile(provider);
    if (otherName) {
      const other = files.optional(projectId, otherName);
      const after = d.withoutContextBlock(other.content);
      if (after !== null) effects.push({ path: other.path, after, expectedHash: other.hash });
    }
    return effects;
  }
}

module.exports = { ProjectDefinitionService };
