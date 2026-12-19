// @ts-check
// Compatibility entry point: the rules live in domain/file-package.cjs and the use cases in application/file-package-service.cjs.
const { cleanBundle } = require("./domain/file-package.cjs");

module.exports = { /** @param {unknown} raw */ bundleValidate: (raw) => cleanBundle(raw) };
