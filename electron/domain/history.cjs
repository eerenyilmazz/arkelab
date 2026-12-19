// @ts-check
// Which personal history lists can be cleared, and when.

const CLEARABLE_HISTORY = ["usage", "runs"];

/** @param {string} type @param {Array<{ status?: string }>} runs */
function assertHistoryClearable(type, runs) {
  if (!CLEARABLE_HISTORY.includes(type)) throw Error("Only usage or run history can be cleared");
  if (runs.some((r) => r.status === "running")) throw Error("Stop the running recipes first");
}

module.exports = { assertHistoryClearable };
