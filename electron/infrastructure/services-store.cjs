// @ts-check
// Adapts the existing Services JSON state to the Store port. Services keeps owning the file and lock.

/** @param {{ data: Record<string, any>, save: () => Record<string, any> }} services @returns {import("../application/store.cjs").Store} */
function servicesStore(services) {
  return { state: () => services.data, save: () => services.save() };
}

module.exports = { servicesStore };
