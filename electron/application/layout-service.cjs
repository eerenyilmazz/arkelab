// @ts-check
const { assertLayoutUpdate, mergeLayout } = require("../domain/workspace-layout.cjs");

/** Saves the workspace layout in the personal preferences. */
class LayoutService {
  /** @param {{ store: import("./store.cjs").Store }} deps */
  constructor({ store }) {
    this.store = store;
  }

  /** @param {string} key @param {Record<string, any>} values */
  save(key, values) {
    assertLayoutUpdate(key, values);
    const data = this.store.state();
    const layouts = (data.preferences.layouts ||= {});
    // defineProperty keeps a key such as "__proto__" an own data property.
    Object.defineProperty(layouts, key, { value: mergeLayout(layouts[key], values), enumerable: true, configurable: true, writable: true });
    return this.store.save();
  }
}

module.exports = { LayoutService };
