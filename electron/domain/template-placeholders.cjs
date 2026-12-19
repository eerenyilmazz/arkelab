// @ts-nocheck
// Template placeholder expansion for saved reusable templates. Moved verbatim from reuse.cjs.
function expand(text, values) {
  return text.replace(
    /\{\{([a-z][a-zA-Z0-9_]{0,31})(\|json)?\}\}/g,
    (all, key, json) =>
      Object.hasOwn(values, key)
        ? json
          ? JSON.stringify(values[key])
          : String(values[key])
        : all,
  );
}

module.exports = { expand };
