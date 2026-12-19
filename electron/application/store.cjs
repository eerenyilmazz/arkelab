// @ts-check
// The persistence port application services depend on, instead of reaching into `Services.data`.

/**
 * @typedef {object} Store
 * @property {() => Record<string, any>} state The current personal state; mutate it, then call `save`.
 * @property {() => Record<string, any>} save Persists the state and returns it.
 */

/** An in-memory store for tests. @param {Record<string, any>} [initial] @returns {Store & { saves: number }} */
function memoryStore(initial = {}) {
  const data = structuredClone(initial);
  const store = {
    saves: 0,
    state: () => data,
    save: () => {
      store.saves++;
      return data;
    },
  };
  return store;
}

module.exports = { memoryStore };
