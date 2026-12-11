const path = require("node:path");
const { createHash } = require("node:crypto");
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sensitive =
  /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-[a-zA-Z0-9_-]{20,}|AKIA[A-Z0-9]{16}|ghp_[a-zA-Z0-9]{20,})\b/;
function parameters(schema, input = {}) {
  const result = {};
  for (const [key, rule] of Object.entries(schema)) {
    let value = Object.hasOwn(input, key) ? input[key] : rule.default;
    if (value === undefined) throw Error(key + " parameter required");
    if (
      typeof value !== rule.type ||
      (rule.type === "number" &&
        (!Number.isSafeInteger(value) || Math.abs(value) > 1000000)) ||
      (rule.type === "string" &&
        (value.length > (rule.maxLength || 120) || /[\0\r\n]/.test(value))) ||
      (rule.enum && !rule.enum.includes(value))
    )
      throw Error(key + " parameter is invalid");
    if (
      rule.format === "slug" &&
      (typeof value !== "string" || !/^[a-z][a-z0-9-]{1,59}$/.test(value))
    )
      throw Error(
        key + " must be 2–60 characters of lowercase letters, digits and hyphens",
      );
    result[key] = value;
  }
  for (const key of Object.keys(input))
    if (!Object.hasOwn(schema, key))
      throw Error("Unknown parameter: " + key);
  return result;
}
function render(text, values, strict = true) {
  return text.replace(
    /\{\{([a-z][a-zA-Z0-9_]{0,31})(\|json)?\}\}/g,
    (_, key, json) => {
      if (!Object.hasOwn(values, key)) {
        if(strict)throw Error("Undefined parameter in template: " + key);
        return _;
      }
      return json ? JSON.stringify(values[key]) : String(values[key]);
    },
  );
}
function cleanBundle(raw) {
  if (
    !raw ||
    raw.format !== "arkelab-file-package" ||
    raw.schema !== 1 ||
    !["starter", "feature"].includes(raw.kind) ||
    !/^[a-z][a-z0-9.-]{2,79}$/.test(raw.id || "") ||
    !/^\d+\.\d+\.\d+$/.test(raw.version || "") ||
    typeof raw.name !== "string" ||
    !raw.name.trim() ||
    raw.name.length > 100 ||
    !Array.isArray(raw.files) ||
    !raw.files.length ||
    raw.files.length > 1000 ||
    raw.commands ||
    raw.hooks ||
    raw.mcp ||
    raw.scripts
  )
    throw Error(
      "Invalid file package manifest; commands/hooks/MCP are not imported",
    );
  const params = {};
  for (const [key, rule] of Object.entries(raw.parameters || {})) {
    if (
      !/^[a-z][a-zA-Z0-9_]{0,31}$/.test(key) ||
      /secret|token|password|api[_-]?key/i.test(key) ||
      !rule ||
      !["string", "number", "boolean"].includes(rule.type)
    )
      throw Error("Invalid parameter schema; secret parameters are not supported");
    if (Object.keys(params).length >= 12) throw Error("At most 12 parameters");
    params[key] = {
      type: rule.type,
      ...(Object.hasOwn(rule, "default") ? { default: rule.default } : {}),
      ...(rule.format === "slug" ? { format: "slug" } : {}),
      ...(Number.isInteger(rule.maxLength) &&
      rule.maxLength > 0 &&
      rule.maxLength <= 200
        ? { maxLength: rule.maxLength }
        : {}),
      ...(Array.isArray(rule.enum) && rule.enum.length <= 30
        ? { enum: rule.enum }
        : {}),
    };
  }
  const defaults = parameters(params),
    files = raw.files.map((file) => {
      if (
        typeof file.path !== "string" ||
        typeof file.content !== "string" ||
        file.content.includes("\0") ||
        sensitive.test(file.content)
      )
        throw Error("Package file or secret check failed");
      return { path: file.path, content: file.content };
    });
  if (Buffer.byteLength(JSON.stringify(files)) > 16 * 1024 * 1024)
    throw Error("Template files exceed the 16MB total limit");
  const requiredFiles = raw.compatibility?.requiredFiles || [],
    forbiddenFiles = raw.compatibility?.forbiddenFiles || [];
  if (
    ![requiredFiles, forbiddenFiles].every(
      (list) =>
        Array.isArray(list) &&
        list.length <= 20 &&
        list.every((f) => typeof f === "string" && f.length < 200),
    )
  )
    throw Error("Invalid compatibility file list");
  const dependencies = raw.dependencies || {};
  if (
    typeof dependencies !== "object" ||
    Array.isArray(dependencies) ||
    Object.keys(dependencies).length > 20 ||
    Object.entries(dependencies).some(
      ([id, version]) =>
        !/^[a-z][a-z0-9.-]{2,79}$/.test(id) ||
        typeof version !== "string" ||
        !/^\d+\.\d+\.\d+$/.test(version) ||
        id === raw.id,
    )
  )
    throw Error("Package dependencies must be a pinned package ID and version");
  const bundle = {
    format: raw.format,
    schema: 1,
    kind: raw.kind,
    id: raw.id,
    version: raw.version,
    name: raw.name.trim(),
    parameters: params,
    files,
    dependencies,
    compatibility: { requiredFiles, forbiddenFiles },
    platforms: ["win32", "darwin", "linux"],
    effects: "text-files-only",
    model: false,
    ...(['snapshot','template'].includes(raw.mode) ? {mode:raw.mode} : {}),
    source: {
      type: "user-reviewed",
      description: String(
        raw.source?.description ||
          "File package reviewed by the user",
      ).slice(0, 300),
    },
  };
  // Validate sample inputs without executing code. JSON sources receive a real syntax check.
  for (const file of files)
    if (bundle.mode !== 'snapshot' && render(file.path, defaults, bundle.mode!=='template').endsWith(".json"))
      JSON.parse(render(file.content, defaults, bundle.mode!=='template'));
  bundle.hash = digest(bundle);
  return bundle;
}
module.exports = {
  bundleValidate(raw) {
    return cleanBundle(raw);
  },
  bundleSave(raw) {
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
    const old = this.data.filePackages.find(
      (p) => p.id === bundle.id && p.version === bundle.version,
    );
    if (old && old.hash !== bundle.hash)
      throw Error(
        "The same package version cannot be changed; give a new version number",
      );
    if (!old) this.data.filePackages.push(bundle);
    return this.save();
  },
  bundleCapture(projectId, values) {
    this.project(projectId);
    if (
      !Array.isArray(values.paths) ||
      !values.paths.length ||
      values.paths.length > 1000
    )
      throw Error("Choose 1–1000 source files");
    let redactions = 0;
    const files = values.paths.map((relative) => {
      const file = this.fileRead(projectId, relative);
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
  },
  async bundlePlan(projectId, bundleId, version, input) {
    this.project(projectId);
    const bundle = this.data.filePackages.find(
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
      if (this.fileOptional(projectId, file).content === null)
        throw Error("File required for compatibility: " + file);
    for (const file of bundle.compatibility.forbiddenFiles)
      if (this.fileOptional(projectId, file).content !== null)
        throw Error("There is an incompatible file: " + file);
    const meta = this.fileOptional(projectId, "arkelab.packages.json"),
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
      const file = this.fileOptional(projectId, target),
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
        const result = await this.mergeText(
          path.join(path.dirname(this.file), "merge-temp"),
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
    return this.filesPlan(projectId, effects, {
      kind: "file-package",
      id: bundle.id,
      version: bundle.version,
      hash: bundle.hash,
      model: false,
    });
  },
};
