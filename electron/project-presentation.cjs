module.exports = {
  projectPresentation(projectId, values) {
    const p = this.project(projectId),
      columns = require("./task-board.cjs").columns;
    if (
      !values ||
      ["phase", "nextStep", "blockers"].some(
        (k) =>
          typeof values[k] !== "string" ||
          values[k].length > (k === "phase" ? 80 : 2000),
      ) ||
      !/^#[0-9a-f]{6}$/i.test(values.color || "")
    )
      throw Error(
        "The project stage, next step, blockers and color value must be valid",
      );
    if (
      !values.columns ||
      !columns.every(
        (k) =>
          typeof values.columns[k] === "string" &&
          values.columns[k].trim() &&
          values.columns[k].length <= 40,
      ) ||
      new Set(columns.map((k) => values.columns[k].trim())).size !==
        columns.length
    )
      throw Error("Nine distinct, short status names are required");
    p.presentation = {
      phase: values.phase.trim(),
      nextStep: values.nextStep.trim(),
      blockers: values.blockers.trim(),
      color: values.color,
      columns: Object.fromEntries(
        columns.map((k) => [k, values.columns[k].trim()]),
      ),
      updatedAt: new Date().toISOString(),
      source: "user-declared",
    };
    return this.save();
  },
};
