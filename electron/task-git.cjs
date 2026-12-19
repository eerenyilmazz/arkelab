// @ts-check
// Compatibility entry point: the rules live in domain/task-git.cjs and the use cases in application/task-git-service.cjs.
const { branchSlug, cardKey } = require("./domain/task-git.cjs");

module.exports = { branchSlug, cardKey };
