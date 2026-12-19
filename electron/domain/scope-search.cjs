// @ts-check
// Pure rules for searching one project or all saved projects.

const QUERY_LENGTH = { min: 2, max: 300 };
const MAX_PROJECTS = 20;
const MAX_RESULTS = 160;
const SCOPE_TYPES = ["project", "global"];

/** @param {unknown} query @param {any} scope */
function assertSearchInput(query, scope) {
  if (typeof query !== "string" || query.trim().length < QUERY_LENGTH.min || query.length > QUERY_LENGTH.max) throw Error("Search must be 2–300 characters");
  if (!scope || !SCOPE_TYPES.includes(scope.type) || typeof scope.id !== "string") throw Error("Choose a single explicit scope for the search");
}

module.exports = { assertSearchInput, MAX_PROJECTS, MAX_RESULTS };
