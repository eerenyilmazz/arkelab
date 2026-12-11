module.exports = {
  scopeSearch(scope, query) {
    if (
      typeof query !== "string" ||
      query.trim().length < 2 ||
      query.length > 300
    )
      throw Error("Search must be 2–300 characters");
    if (
      !scope ||
      !["project", "global"].includes(scope.type) ||
      typeof scope.id !== "string"
    )
      throw Error("Choose a single explicit scope for the search");
    // global: all saved projects; project: a single project.
    const allowed =
      scope.type === "project" ? [this.project(scope.id)] : this.data.projects;
    const results = [],
      errors = [];
    let truncated = allowed.length > 20;
    for (const p of allowed.slice(0, 20)) {
      try {
        const value = this.contextSearch(p.id, query);
        truncated ||= value.truncated;
        for (const r of value.results)
          if (results.length < 160)
            results.push({ ...r, projectId: p.id, projectName: p.name });
          else truncated = true;
      } catch (error) {
        errors.push({ projectId: p.id, message: error.message });
      }
    }
    return {
      scope,
      results,
      errors,
      truncated,
      searchedProjects: allowed.slice(0, 20).map((p) => p.id),
      source: "Local text index with the scope filter applied; no model",
    };
  },
};
