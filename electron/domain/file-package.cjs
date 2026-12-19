// @ts-check
// Pure rules for versioned file packages: validation, parameters, rendering and secret patterns. Moved verbatim from file-packages.cjs.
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
  /** @type {Record<string, any>} */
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

module.exports = { digest, parameters, render, cleanBundle, sensitive };
