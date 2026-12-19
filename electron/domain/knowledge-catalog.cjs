// @ts-nocheck
// Pure rules for knowledge packages and the shared catalog. Moved verbatim from team.cjs; typed later.
const { createHash } = require("node:crypto");
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function text(v, max = 200) {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw Error("Invalid package/catalog text");
  return v.trim();
}
/** @param {any} raw @param {(bundle: any) => any} validateBundle */
function cleanCatalog(raw, validateBundle) {
  if (
    !raw ||
    ![1, 2].includes(raw.schema) ||
    !Array.isArray(raw.packages)
  )
    throw Error("Unsupported catalog schema");
  // The studios/workspaces fields in old catalogs are ignored; studios and workspaces were removed.
  if (raw.packages.length > 500)
    throw Error("The catalog exceeds the 500-record limit");
  for (const p of raw.packages)
    if (
      (p.kind && p.kind !== "knowledge") ||
      p.hooks ||
      p.scripts ||
      p.commands ||
      p.mcp
    )
      throw Error(
        "This catalog only supports knowledge packages; runnable packages were not imported",
      );
  const packages = raw.packages.map((p) => ({
    id: text(p.id),
    name: text(p.name, 80),
    version: text(p.version, 40),
    description:
      typeof p.description === "string" ? p.description.slice(0, 2000) : "",
    content: text(p.content, 60000),
    source:
      typeof p.source === "string"
        ? p.source.slice(0, 500)
        : "Imported catalog",
    kind: "knowledge",
  }));
  const filePackages = raw.schema === 2 ? raw.filePackages : [];
  if (!Array.isArray(filePackages) || filePackages.length > 100)
    throw Error("Invalid file package catalog list");
  const bundles = filePackages.map((p) => validateBundle(p));
  if (
    new Set(bundles.map((p) => p.id + "@" + p.version)).size !== bundles.length
  )
    throw Error("Duplicate file package version");
  for (const collection of [packages])
    if (
      collection.some((e) =>
        ["__proto__", "constructor", "prototype"].includes(e.id),
      ) ||
      new Set(collection.map((e) => e.id)).size !== collection.length
    )
      throw Error("Duplicate catalog ID");
  return {
    schema: raw.schema,
    packages,
    ...(raw.schema === 2 ? { filePackages: bundles } : {}),
  };
}
const identity = (type, item) =>
  type === "filePackages" ? item.id + "@" + item.version : item.id;
/** @param {any} data @param {(bundle: any) => any} validateBundle @param {boolean} [exporting] */
function catalog(data, validateBundle, exporting = false) {
  const bundles = (data.filePackages || []).filter(
    (p) =>
      !exporting ||
      data.preferences?.sharedFilePackages?.includes(p.id + "@" + p.version),
  );
  return cleanCatalog({
    schema: bundles.length ? 2 : 1,
    packages: data.packages
      .map((p) =>
        exporting && data.catalogOverrides?.[p.id]
          ? data.catalogBaseSnapshots?.["packages:" + p.id] || null
          : p,
      )
      .filter(Boolean),
    filePackages: bundles,
  }, validateBundle);
}

module.exports = { digest, text, cleanCatalog, identity, catalog };
