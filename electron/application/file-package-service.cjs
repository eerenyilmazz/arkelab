// @ts-check
// Moved verbatim from file-packages.cjs (ADR-007).
const path = require("node:path");
const { parameters, render, cleanBundle, sensitive } = require("../domain/file-package.cjs");

/** Versioned file packages: validate, save, capture from project files and plan a three-way install/update. */
class FilePackageService {
  /** `merge(local, base, incoming)` runs the three-way text merge. */
  constructor({ store, projects, files, planFiles, merge }) {
    this.store = store;
    this.projects = projects;
    this.files = files;
    this.planFiles = planFiles;
    this.merge = merge;
  }


  validate(raw) {
    return cleanBundle(raw);
  }

  save(raw) {
    const data = this.store.state();
    const bundle = cleanBundle(raw);
    // Validate targets even before a project is chosen; actual scope and symlinks are checked in plan.
    for (const file of bundle.files) {
      const target = bundle.mode === 'snapshot' ? file.path : render(file.path, parameters(bundle.parameters));
      if (
        path.isAbsolute(target) ||
        target.split(/[\\/]/).includes("..") ||
        /[\0\r\n]/.test(target) ||
        target === "arkelab.packages.json"
      )
        throw Error("Invalid package target");
    }
    const old = data.filePackages.find(
      (p) => p.id === bundle.id && p.version === bundle.version,
    );
    if (old && old.hash !== bundle.hash)
      throw Error(
        "The same package version cannot be changed; give a new version number",
      );
    if (!old) data.filePackages.push(bundle);
    return this.store.save();
  }

  capture(projectId, values) {
    this.projects.get(projectId);
    if (
      !Array.isArray(values.paths) ||
      !values.paths.length ||
      values.paths.length > 1000
    )
      throw Error("Choose 1–1000 source files");
    let redactions = 0;
    const files = values.paths.map((relative) => {
      const file = this.files.read(projectId, relative);
      if (sensitive.test(file.content))
        throw Error(
          relative + " contains a known secret format; the package was not prepared",
        );
      if(values.mode === 'snapshot' && /(?:api[_-]?key|token|password|secret)\s*[=:]\s*["'][^"'\r\n]{4,}["']/i.test(file.content))throw Error(relative+' may be a credential; remove this file from the selection or review its content.');
      let content = file.content.replace(
        /((?:api[_-]?key|token|password|secret)\s*[=:]\s*)["'][^"'\r\n]{4,}["']/gi,
        (_, prefix) => {
          redactions++;
          return prefix + '"[REDACTED]"';
        },
      );
      for (const [key, rule] of Object.entries(values.mode === 'snapshot' ? {} : values.parameters || {}))
        if (
          rule.type === "string" &&
          typeof rule.default === "string" &&
          rule.default.length >= 3
        )
          content = content.split(rule.default).join("{{" + key + "}}");
      return { path: relative, content };
    });
    const draft = cleanBundle({
      format: "arkelab-file-package",
      schema: 1,
      kind: values.kind || "feature",
      id: values.id,
      version: values.version,
      name: values.name,
      files,
      parameters: values.parameters || {},
      mode: values.mode,
      source: {
        description: "Package prepared from the selected project files without a model",
      },
    });
    return {
      draft,
      redactions,
      reviewRequired: true,
      warning:
        "The secret scan is limited to known patterns; review all files and project-specific content",
    };
  }

  async plan(projectId, bundleId, version, input) {
    const data = this.store.state();
    this.projects.get(projectId);
    const bundle = data.filePackages.find(
      (p) => p.id === bundleId && p.version === version,
    );
    if (!bundle) throw Error("Local package version not found");
    const values = parameters(bundle.parameters, input),
      targetFiles = {};
    for (const f of bundle.files) {
      const target = bundle.mode === 'snapshot' ? f.path : render(f.path, values),
        content = bundle.mode === 'snapshot' ? f.content : render(f.content, values);
      if (
        target === "arkelab.packages.json" ||
        Object.hasOwn(targetFiles, target)
      )
        throw Error("Package targets conflict");
      if (target.endsWith(".json")) JSON.parse(content);
      targetFiles[target] = content;
    }
    for (const file of bundle.compatibility.requiredFiles)
      if (this.files.optional(projectId, file).content === null)
        throw Error("File required for compatibility: " + file);
    for (const file of bundle.compatibility.forbiddenFiles)
      if (this.files.optional(projectId, file).content !== null)
        throw Error("There is an incompatible file: " + file);
    const meta = this.files.optional(projectId, "arkelab.packages.json"),
      manifest = meta.content
        ? JSON.parse(meta.content)
        : { schema: 1, packages: {} };
    if (
      manifest.schema !== 1 ||
      !manifest.packages ||
      typeof manifest.packages !== "object" ||
      Array.isArray(manifest.packages)
    )
      throw Error("Invalid package tracking manifest");
    for (const [id, version] of Object.entries(bundle.dependencies || {}))
      if (manifest.packages[id]?.version !== version)
        throw Error(
          "Apply the required package version first: " + id + "@" + version,
        );
    const previous = Object.hasOwn(manifest.packages, bundleId)
      ? manifest.packages[bundleId]
      : null;
    if (
      previous &&
      (!previous.baseFiles ||
        typeof previous.baseFiles !== "object" ||
        Array.isArray(previous.baseFiles))
    )
      throw Error("The previous version's base files are missing; cannot update automatically");
    const effects = [];
    for (const target of new Set([
      ...Object.keys(previous?.baseFiles || {}),
      ...Object.keys(targetFiles),
    ])) {
      const file = this.files.optional(projectId, target),
        base =
          previous && Object.hasOwn(previous.baseFiles, target)
            ? previous.baseFiles[target]
            : null;
      const incoming = Object.hasOwn(targetFiles, target)
        ? targetFiles[target]
        : null;
      let merged = incoming,
        conflict = false;
      if (file.content === base) merged = incoming;
      else if (incoming === base || file.content === incoming)
        merged = file.content;
      else if (
        [base, file.content, incoming].every((x) => typeof x === "string")
      ) {
        const result = await this.merge(
          file.content,
          base,
          incoming,
        );
        merged = result.merged;
        conflict = result.conflict;
      } else {
        conflict = true;
        merged = file.content;
      }
      effects.push({
        path: target,
        after: merged,
        expectedHash: file.hash,
        ...(conflict ? { conflict, incoming, base } : {}),
      });
    }
    Object.defineProperty(manifest.packages, bundleId, {
      value: {
        id: bundle.id,
        version: bundle.version,
        hash: bundle.hash,
        parameters: values,
        baseFiles: targetFiles,
      },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const metadata = JSON.stringify(manifest, null, 2);
    if (Buffer.byteLength(metadata) > 240000)
      throw Error("The project package manifest exceeds the size limit");
    effects.push({
      path: "arkelab.packages.json",
      after: metadata,
      expectedHash: meta.hash,
    });
    return this.planFiles(projectId, effects, {
      kind: "file-package",
      id: bundle.id,
      version: bundle.version,
      hash: bundle.hash,
      model: false,
    });
  }
}

module.exports = { FilePackageService };
