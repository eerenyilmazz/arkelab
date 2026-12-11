function validateBackup(data) {
  let nodes = 0;
  const visit = (v, depth) => {
    if (++nodes > 200000 || depth > 30)
      throw Error("Backup structure exceeds the limit");
    if (!v || typeof v !== "object") return;
    for (const key of Object.keys(v)) {
      if (["__proto__", "constructor", "prototype"].includes(key))
        throw Error("The backup has an unsupported special field");
      visit(v[key], depth + 1);
    }
  };
  visit(data, 0);
  const arrays = [
    "studios",
    "workspaces",
    "projects",
    "tasks",
    "sessions",
    "packages",
    "runs",
    "decisions",
    "usage",
    "incoming",
    "integrations",
    "workflows",
    "filePackages",
    "modelEndpoints",
    "modelRuns",
    "dailyRoutines",
    "dailyRoutineRuns",
  ];
  for (const key of arrays)
    if (
      data[key] !== undefined &&
      (!Array.isArray(data[key]) ||
        data[key].length > 10000 ||
        data[key].some((v) => !v || typeof v !== "object" || Array.isArray(v)))
    )
      throw Error("Invalid backup collection: " + key);
  const text = (v, max = 200) =>
    typeof v === "string" && v.trim() && v.length <= max && !v.includes("\0");
  for (const key of ["projects", "tasks"]) {
    const rows = data[key];
    if (
      !Array.isArray(rows) ||
      rows.some((r) => !text(r.id)) ||
      new Set(rows.map((r) => r.id)).size !== rows.length
    )
      throw Error("Invalid backup IDs: " + key);
  }
  if (
    data.projects.some((p) => !text(p.name, 200) || !text(p.path, 4096)) ||
    data.tasks.some(
      (t) =>
        !text(t.title, 300) ||
        ![
          "todo",
          "triage",
          "ready",
          "in_progress",
          "in_review",
          "in_test",
          "blocked",
          "done",
          "cancelled",
          "planned",
          "running",
          "review",
        ].includes(t.status) ||
        !data.projects.some((p) => p.id === t.projectId),
    )
  )
    throw Error("Invalid backup project/task links");
  if (
    data.preferences != null &&
    (typeof data.preferences !== "object" || Array.isArray(data.preferences))
  )
    throw Error("Invalid backup preferences");
  for (const w of data.workflows || [])
    if (
      !text(w.id) ||
      !text(w.name, 80) ||
      !Array.isArray(w.steps) ||
      !w.steps.length ||
      w.steps.length > 20 ||
      w.steps.some(
        (s) =>
          !s ||
          !["recipe", "agent", "review", "condition", "wait"].includes(s.type),
      )
    )
      throw Error("Invalid backup workflow structure");
  for(const routine of data.dailyRoutines||[]){if(!text(routine.id)||!data.projects.some(p=>p.id===routine.projectId)||!Array.isArray(routine.revisions)||!routine.revisions.length||routine.revisions.length>50)throw Error('Invalid backup workflow record');for(const [i,version] of routine.revisions.entries()){if(version.version!==i+1)throw Error('Invalid backup workflow version');require('./daily-routines.cjs').definition(version);}}
  for(const run of data.dailyRoutineRuns||[]){if(!text(run.id)||!data.projects.some(p=>p.id===run.projectId)||!Array.isArray(run.steps)||run.steps.length>20||run.steps.some(s=>!s||typeof s.type!=='string'||typeof (s.output||'')!=='string'||(s.output||'').length>32000))throw Error('Invalid backup workflow history');if(['running','cancelling'].includes(run.status)){run.status='interrupted';run.error='Work from the backup was not resumed automatically.';}}
  return data;
}
module.exports = { validateBackup };
