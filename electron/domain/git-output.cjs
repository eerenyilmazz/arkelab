// @ts-check
// Parsing helpers for Git's tab-separated output.

/** @template T @param {string} text @param {(columns: string[]) => T} map @returns {T[]} */
function parseRows(text, map) {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => map(line.split("\t")));
}

module.exports = { parseRows };
