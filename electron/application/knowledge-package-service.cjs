// @ts-check
// Moved verbatim from team.cjs (ADR-007).
const { digest, cleanCatalog, catalog } = require("../domain/knowledge-catalog.cjs");

/** Saves knowledge packages and pins them to projects. */
class KnowledgePackageService {
  constructor({ store, projects, validateBundle, newId, now = () => new Date().toISOString() }) {
    this.store = store;
    this.projects = projects;
    this.validateBundle = validateBundle;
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

  save(values) {
    const data = this.store.state();
    const item = this.clean({
      schema: 1,
      packages: [{ ...values, id: values.id || this.newId() }],
    }).packages[0];
    const index = data.packages.findIndex((p) => p.id === item.id);
    const base = data.catalogBaseSnapshots["packages:" + item.id];
    if (base && digest(base) !== digest(item))
      data.catalogOverrides[item.id] = {
        remoteHash: digest(base),
        mergedHash: digest(item),
        at: this.now(),
      };
    else if (base) delete data.catalogOverrides[item.id];
    if (index >= 0) data.packages[index] = item;
    else data.packages.push(item);
    return this.store.save();
  }

  pin(projectId, packageId) {
    const data = this.store.state();
    const p = this.projects.get(projectId),
      pkg = data.packages.find((p) => p.id === packageId);
    if (!pkg) throw Error("Package not found");
    p.pins ||= {};
    p.pins[packageId] = {
      version: pkg.version,
      hash: digest(pkg),
      snapshot: pkg,
    };
    return this.store.save();
  }
}

module.exports = { KnowledgePackageService };
