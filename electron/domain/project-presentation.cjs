// @ts-check
// Pure rules for the user-declared project presentation (stage, next step, blockers, color, column names).

const TEXT_LIMITS = { phase: 80, nextStep: 2000, blockers: 2000 };
const COLUMN_NAME_LIMIT = 40;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Validates the input and returns the presentation record to store.
 * @param {any} values
 * @param {readonly string[]} columns the task board's column keys
 * @param {string} now ISO timestamp
 */
function buildPresentation(values, columns, now) {
  if (!values || Object.entries(TEXT_LIMITS).some(([k, limit]) => typeof values[k] !== "string" || values[k].length > limit) || !HEX_COLOR.test(values.color || ""))
    throw Error("The project stage, next step, blockers and color value must be valid");
  if (
    !values.columns ||
    !columns.every((k) => typeof values.columns[k] === "string" && values.columns[k].trim() && values.columns[k].length <= COLUMN_NAME_LIMIT) ||
    new Set(columns.map((k) => values.columns[k].trim())).size !== columns.length
  )
    throw Error("Nine distinct, short status names are required");
  return {
    phase: values.phase.trim(),
    nextStep: values.nextStep.trim(),
    blockers: values.blockers.trim(),
    color: values.color,
    columns: Object.fromEntries(columns.map((k) => [k, values.columns[k].trim()])),
    updatedAt: now,
    source: "user-declared",
  };
}

module.exports = { buildPresentation };
