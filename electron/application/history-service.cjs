// @ts-check
const { assertHistoryClearable } = require("../domain/history.cjs");

/** Clears personal history lists. */
class HistoryService {
  /** @param {{ store: import("./store.cjs").Store }} deps */
  constructor({ store }) {
    this.store = store;
  }

  /** @param {string} type */
  clear(type) {
    const data = this.store.state();
    assertHistoryClearable(type, data.runs);
    data[type] = [];
    return this.store.save();
  }
}

module.exports = { HistoryService };
