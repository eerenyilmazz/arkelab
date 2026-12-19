// @ts-check
// Moved verbatim from team.cjs (ADR-007).
const { digest, cleanCatalog, identity, catalog } = require("../domain/knowledge-catalog.cjs");

/** Exports the shared catalog and turns an incoming catalog into proposals to accept, merge or defer. */
class CatalogService {
  /** `merge(local, base, incoming)` runs the three-way text merge. */
  constructor({ store, validateBundle, merge, newId, now = () => new Date().toISOString() }) {
    this.store = store;
    this.validateBundle = validateBundle;
    this.merge = merge;
    this.newId = newId;
    this.now = now;
  }

  /** @param {any} raw */
  clean(raw) {
    return cleanCatalog(raw, this.validateBundle);
  }

  /** @param {any} data @param {boolean} [exporting] */
  snapshot(data, exporting = false) {
    return catalog(data, this.validateBundle, exporting);
  }

  exportCatalog() {
    const data = this.store.state();
    return this.snapshot(data, true);
  }

  preview(raw) {
    const data = this.store.state();
    const incoming = this.clean(raw),
      current = this.snapshot(data),
      proposals = [];
    for (const type of ["packages", "filePackages"])
      for (const item of incoming[type] || []) {
        const local = (current[type] || []).find(
          (e) => identity(type, e) === identity(type, item),
        );
        if (local && digest(local) === digest(item)) continue;
        const key = type + ":" + identity(type, item),
          base = data.catalogBase[key];
        const conflict = !!(
          base &&
          local &&
          digest(local) !== base &&
          digest(item) !== base
        );
        const pinned =
          type === "packages" &&
          data.projects.some((p) => p.pins?.[item.id]);
        proposals.push({
          id: this.newId(),
          type,
          item,
          local: local || null,
          localHash: local ? digest(local) : null,
          conflict,
          immutableConflict:
            type === "filePackages" && !!local && local.hash !== item.hash,
          pinned,
          status: "pending",
          receivedAt: this.now(),
        });
      }
    data.incoming = proposals;
    this.store.save();
    return proposals;
  }

  accept(id, resolution) {
    const data = this.store.state();
    const proposal = data.incoming.find((p) => p.id === id);
    if (!proposal || proposal.status !== "pending")
      throw Error("The suggestion is no longer valid");
    if (
      !["packages", "filePackages"].includes(
        proposal.type,
      )
    )
      throw Error("Invalid catalog suggestion type");
    if (proposal.type === "filePackages")
      proposal.item = this.validateBundle(
        proposal.item,
      );
    else {
      const checked = this.clean({
        schema: 1,
        packages: proposal.type === "packages" ? [proposal.item] : [],
      });
      proposal.item = checked[proposal.type].find(
        (item) => item.id === proposal.item.id,
      );
    }
    const list = data[proposal.type],
      index = list.findIndex(
        (e) =>
          identity(proposal.type, e) === identity(proposal.type, proposal.item),
      ),
      current = (this.snapshot(data)[proposal.type] || []).find(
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
      Object.defineProperty(data.catalogOverrides, proposal.item.id, {
        value: {
          remoteHash: digest(proposal.item),
          mergedHash: digest(accepted),
          at: this.now(),
        },
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else if (proposal.type === "packages")
      delete data.catalogOverrides[proposal.item.id];
    if (index >= 0)
      list[index] =
        proposal.type === "packages"
          ? accepted
          : { ...list[index], ...accepted };
    else list.push(accepted);
    const key = proposal.type + ":" + identity(proposal.type, proposal.item);
    data.catalogBaseSnapshots[key] = proposal.item;
    data.catalogBase[key] = digest(proposal.item);
    proposal.status = "accepted";
    return this.store.save();
  }

  async mergePlan(id) {
    const data = this.store.state();
    const p = data.incoming.find(
      (p) => p.id === id && p.status === "pending" && p.type === "packages",
    );
    const base = p && data.catalogBaseSnapshots["packages:" + p.item.id];
    if (!p || !p.local || !base)
      throw Error(
        "A three-way merge requires the previously accepted base version",
      );
    if (
      digest(
        this.snapshot(data).packages.find((item) => item.id === p.item.id),
      ) !== p.localHash
    )
      throw Error("The local package changed; compare again");
    const result = await this.merge(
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
  }

  defer(id) {
    const data = this.store.state();
    const p = data.incoming.find((p) => p.id === id);
    if (!p || p.status !== "pending") throw Error("The suggestion is no longer valid");
    p.status = "deferred";
    return this.store.save();
  }
}

module.exports = { CatalogService };
