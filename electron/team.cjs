const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function text(v, max = 200) {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw Error("Invalid package/catalog text");
  return v.trim();
}
function cleanCatalog(raw) {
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
  const bundles = filePackages.map((p) =>
    require("./file-packages.cjs").bundleValidate(p),
  );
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
function catalog(data, exporting = false) {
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
  });
}
module.exports = {
  packageSave(values) {
    const item = cleanCatalog({
      schema: 1,
      packages: [{ ...values, id: values.id || randomUUID() }],
    }).packages[0];
    const index = this.data.packages.findIndex((p) => p.id === item.id);
    const base = this.data.catalogBaseSnapshots["packages:" + item.id];
    if (base && digest(base) !== digest(item))
      this.data.catalogOverrides[item.id] = {
        remoteHash: digest(base),
        mergedHash: digest(item),
        at: new Date().toISOString(),
      };
    else if (base) delete this.data.catalogOverrides[item.id];
    if (index >= 0) this.data.packages[index] = item;
    else this.data.packages.push(item);
    return this.save();
  },
  packagePin(projectId, packageId) {
    const p = this.project(projectId),
      pkg = this.data.packages.find((p) => p.id === packageId);
    if (!pkg) throw Error("Package not found");
    p.pins ||= {};
    p.pins[packageId] = {
      version: pkg.version,
      hash: digest(pkg),
      snapshot: pkg,
    };
    return this.save();
  },
  catalogExport() {
    return catalog(this.data, true);
  },
  catalogPreview(raw) {
    const incoming = cleanCatalog(raw),
      current = catalog(this.data),
      proposals = [];
    for (const type of ["packages", "filePackages"])
      for (const item of incoming[type] || []) {
        const local = (current[type] || []).find(
          (e) => identity(type, e) === identity(type, item),
        );
        if (local && digest(local) === digest(item)) continue;
        const key = type + ":" + identity(type, item),
          base = this.data.catalogBase[key];
        const conflict = !!(
          base &&
          local &&
          digest(local) !== base &&
          digest(item) !== base
        );
        const pinned =
          type === "packages" &&
          this.data.projects.some((p) => p.pins?.[item.id]);
        proposals.push({
          id: randomUUID(),
          type,
          item,
          local: local || null,
          localHash: local ? digest(local) : null,
          conflict,
          immutableConflict:
            type === "filePackages" && !!local && local.hash !== item.hash,
          pinned,
          status: "pending",
          receivedAt: new Date().toISOString(),
        });
      }
    this.data.incoming = proposals;
    this.save();
    return proposals;
  },
  catalogAccept(id, resolution) {
    const proposal = this.data.incoming.find((p) => p.id === id);
    if (!proposal || proposal.status !== "pending")
      throw Error("The suggestion is no longer valid");
    if (
      !["packages", "filePackages"].includes(
        proposal.type,
      )
    )
      throw Error("Invalid catalog suggestion type");
    if (proposal.type === "filePackages")
      proposal.item = require("./file-packages.cjs").bundleValidate(
        proposal.item,
      );
    else {
      const checked = cleanCatalog({
        schema: 1,
        packages: proposal.type === "packages" ? [proposal.item] : [],
      });
      proposal.item = checked[proposal.type].find(
        (item) => item.id === proposal.item.id,
      );
    }
    const list = this.data[proposal.type],
      index = list.findIndex(
        (e) =>
          identity(proposal.type, e) === identity(proposal.type, proposal.item),
      ),
      current = (catalog(this.data)[proposal.type] || []).find(
        (e) =>
          identity(proposal.type, e) === identity(proposal.type, proposal.item),
      );
    if ((current ? digest(current) : null) !== proposal.localHash)
      throw Error("The local record changed; compare the catalog again");
    if (
      proposal.immutableConflict ||
      (proposal.type === "filePackages" &&
        current &&
        current.hash !== proposal.item.hash)
    )
      throw Error(
        "The same file package version cannot be changed with different content; the publisher must release a new version",
      );
    let accepted = proposal.item;
    if (resolution?.mode === "manual") {
      if (
        proposal.type !== "packages" ||
        typeof resolution.content !== "string" ||
        !resolution.content.trim() ||
        resolution.content.length > 60000 ||
        /^(<<<<<<<|\|\|\|\|\|\|\||=======|>>>>>>>)/m.test(resolution.content)
      )
        throw Error("Resolved personal content is required for a knowledge package");
      accepted = {
        ...proposal.item,
        content: resolution.content,
        personalOverride: true,
      };
      Object.defineProperty(this.data.catalogOverrides, proposal.item.id, {
        value: {
          remoteHash: digest(proposal.item),
          mergedHash: digest(accepted),
          at: new Date().toISOString(),
        },
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else if (proposal.type === "packages")
      delete this.data.catalogOverrides[proposal.item.id];
    if (index >= 0)
      list[index] =
        proposal.type === "packages"
          ? accepted
          : { ...list[index], ...accepted };
    else list.push(accepted);
    const key = proposal.type + ":" + identity(proposal.type, proposal.item);
    this.data.catalogBaseSnapshots[key] = proposal.item;
    this.data.catalogBase[key] = digest(proposal.item);
    proposal.status = "accepted";
    return this.save();
  },
  async catalogMergePlan(id) {
    const p = this.data.incoming.find(
      (p) => p.id === id && p.status === "pending" && p.type === "packages",
    );
    const base = p && this.data.catalogBaseSnapshots["packages:" + p.item.id];
    if (!p || !p.local || !base)
      throw Error(
        "A three-way merge requires the previously accepted base version",
      );
    if (
      digest(
        catalog(this.data).packages.find((item) => item.id === p.item.id),
      ) !== p.localHash
    )
      throw Error("The local package changed; compare again");
    const result = await this.mergeText(
      path.join(path.dirname(this.file), "merge-temp"),
      p.local.content,
      base.content,
      p.item.content,
    );
    return {
      ...result,
      base: base.content,
      local: p.local.content,
      incoming: p.item.content,
    };
  },
  catalogDefer(id) {
    const p = this.data.incoming.find((p) => p.id === id);
    if (!p || p.status !== "pending") throw Error("The suggestion is no longer valid");
    p.status = "deferred";
    return this.save();
  },
  usageAdd(event) {
    const source = text(event.source),
      eventId = text(event.eventId);
    if (
      this.data.usage.some((e) => e.source === source && e.eventId === eventId)
    )
      return this.save();
    if (!["measured", "estimated", "unknown"].includes(event.quality))
      throw Error("Invalid measurement quality");
    const entry = {
      source,
      eventId,
      quality: event.quality,
      projectId: event.projectId,
      sessionId: event.sessionId || null,
      provider: text(event.provider),
      at: new Date().toISOString(),
      input: null,
      output: null,
    };
    this.project(entry.projectId);
    for (const key of ["input", "output"])
      if (event[key] != null) {
        if (!Number.isSafeInteger(event[key]) || event[key] < 0)
          throw Error("Invalid token count");
        entry[key] = event[key];
      }
    if(event.model!=null){if(typeof event.model!=='string'||!event.model.trim()||event.model.length>200)throw Error('Invalid model name');entry.model=event.model;}
    for(const key of ['cachedInput','cacheWriteInput','reasoningOutput'])if(event[key]!=null){if(!Number.isSafeInteger(event[key])||event[key]<0)throw Error('Invalid usage detail');entry[key]=event[key];}
    if (entry.quality === "unknown") entry.input = entry.output = null;
    this.data.usage.push(entry);
    return this.save();
  },
};
