const definitionFile = "arkelab.project.json";
module.exports = {
  definitionRead(projectId) {
    const file = this.fileOptional(projectId, definitionFile);
    return {
      ...file,
      definition: file.content ? JSON.parse(file.content) : null,
    };
  },
  definitionPlan(projectId, values, provider) {
    const project = this.project(projectId),
      current = this.definitionRead(projectId);
    if (current.definition && current.definition.schema !== 1)
      throw Error("Project definition schema not supported");
    const scripts = this.projectScan(projectId).scripts,
      commands = {};
    for (const key of ["start", "test", "build"]) {
      const script = values.commands?.[key];
      if (script) {
        if (typeof scripts[script] !== "string")
          throw Error("Npm script not found: " + script);
        commands[key] = { type: "npm-script", name: script };
      }
    }
    if (
      typeof values.doneCriteria !== "string" ||
      values.doneCriteria.length > 6000 ||
      !["local", "jira", "mixed"].includes(values.taskSource)
    )
      throw Error("Invalid completion criteria or task source");
    const documents = values.documents || [],
      paths = values.paths || [];
    if (
      ![documents, paths].every(
        (list) =>
          Array.isArray(list) &&
          list.length <= 20 &&
          list.every(
            (p) =>
              typeof p === "string" &&
              p.length <= 200 &&
              !/^(?:[a-zA-Z]:|\/|\\)/.test(p) &&
              !p.split(/[\\/]/).includes(".."),
          ),
      )
    )
      throw Error("The project scope must contain relative paths");
    for (const doc of documents) this.fileRead(projectId, doc);
    const pins = Object.entries(project.pins || {}).map(([id, pin]) => ({
      id,
      version: pin.version,
      hash: pin.hash,
    }));
    const definition = {
      ...current.definition,
      schema: 1,
      commands,
      scope: { paths, enforcement: "advisory" },
      documents,
      knowledgePins: pins,
      taskSource: values.taskSource,
      automation: { autoStart: false, continueOnQuota: false },
      doneCriteria: values.doneCriteria,
    };
    const effects = [
      {path:'arkelab-scope.md',after:require('./scope-notes.cjs').markdown(this,projectId),expectedHash:this.fileOptional(projectId,'arkelab-scope.md').hash},
      {
        path: definitionFile,
        after: JSON.stringify(definition, null, 2),
        expectedHash: current.hash,
      },
    ];
    if (provider) {
      if (!["codex", "claude", "gemini", "all"].includes(provider))
        throw Error("Instruction adapter not supported");
      effects.push(...require("./agent-guidance.cjs").effects(this,projectId));
      const context = this.fileOptional(projectId, "arkelab-context.md");
      const content = [
        "# ArkeLab project work definition",
        "",
        "Source: arkelab.project.json. Scope paths are a guide; they are not an OS access restriction.",
        "",
        "## Commands",
        ...Object.entries(commands).map(
          ([role, command]) => `- ${role}: npm run ${command.name}`,
        ),
        "",
        "## Document references",
        ...documents.map((d) => "- " + d),
        "",
        "## Folders to work in (guide)",
        ...paths.map((p) => "- " + p),
        "",
        'ArkeLab company, role and tool guide: arkelab-scope.md',
        require("./tool-catalog.cjs").guideFor(this, projectId, require("./daily-agent-guide.cjs")),
        "",
        "## Completion criteria",
        values.doneCriteria || "Not specified",
        "",
        "## Packages",
        ...pins.map((p) => `- ${p.id} @ ${p.version}`),
        "",
      ].join("\n");
      effects.push({
        path: "arkelab-context.md",
        after: content,
        expectedHash: context.hash,
      });
      const start = "<!-- arkelab:context:start -->",
        end = "<!-- arkelab:context:end -->";
      for (const selectedProvider of provider === "all"
        ? ["codex", "claude", "gemini"]
        : [provider]) {
        const file = this.fileOptional(
          projectId,
          selectedProvider === "codex"
            ? "AGENTS.md"
            : selectedProvider === "claude"
              ? "CLAUDE.md"
              : "GEMINI.md",
        );
        const agentBlock = require("./agent-block.cjs"),
          block = agentBlock.build(this, projectId, selectedProvider);
        const after = agentBlock.replace(file.content, block);
        effects.push({ path: file.path, after, expectedHash: file.hash });
      }
      if (provider !== "all" && provider !== "gemini") {
        const other = this.fileOptional(
          projectId,
          provider === "codex" ? "CLAUDE.md" : "AGENTS.md",
        );
        if (other.content?.includes(start) || other.content?.includes(end)) {
          if (
            other.content.split(start).length !== 2 ||
            other.content.split(end).length !== 2 ||
            other.content.indexOf(end) < other.content.indexOf(start)
          )
            throw Error("The ArkeLab section in the other provider file is ambiguous");
          effects.push({
            path: other.path,
            after:
              other.content.slice(0, other.content.indexOf(start)) +
              other.content.slice(other.content.indexOf(end) + end.length),
            expectedHash: other.hash,
          });
        }
      }
    }
    return this.filesPlan(projectId, effects, {
      kind: "project-definition",
      provider: provider || null,
    });
  },
};
