const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
module.exports = {
  featurePlan(projectId, type) {
    const project = this.project(projectId);
    let plan;
    if (type === "editorconfig") {
      const target = path.join(project.path, ".editorconfig");
      if (fs.existsSync(target))
        throw Error(".editorconfig already exists; the existing file is not overwritten");
      plan = {
        projectId,
        type,
        path: ".editorconfig",
        before: null,
        after:
          "root = true\n\n[*]\ncharset = utf-8\nend_of_line = lf\ninsert_final_newline = true\nindent_style = space\nindent_size = 2\n",
        expectedHash: null,
        idempotent: false,
      };
    } else if (type === "html-lang-en") {
      const file = this.fileRead(projectId, "index.html");
      if (!/^\s*(?:<!doctype html>\s*)?<html\b/i.test(file.content))
        throw Error("No supported HTML root tag found");
      const after = file.content.replace(/<html\b[^>]*>/i, (tag) =>
        /\slang\s*=/i.test(tag)
          ? tag.replace(
              /\slang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
              ' lang="en"',
            )
          : tag.replace(/>$/, ' lang="en">'),
      );
      plan = {
        projectId,
        type,
        path: "index.html",
        before: file.content,
        after,
        expectedHash: file.hash,
        idempotent: true,
      };
    } else throw Error("Unsupported feature or transform package");
    plan.id = randomUUID();
    plan.version = "1.0.0";
    plan.createdAt = Date.now();
    plan.hash = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
    this._featurePlans ||= new Map();
    if (this._featurePlans.size > 20) this._featurePlans.clear();
    this._featurePlans.set(plan.id, plan);
    return plan;
  },
  featureApply(id, hash) {
    const plan = this._featurePlans?.get(id);
    if (!plan || plan.hash !== hash || Date.now() - plan.createdAt > 15 * 60000)
      throw Error("The package plan is invalid or expired");
    if (plan.type === "editorconfig") {
      const root = fs.realpathSync(this.project(plan.projectId).path);
      fs.writeFileSync(path.join(root, ".editorconfig"), plan.after, {
        flag: "wx",
      });
    } else if (plan.before !== plan.after)
      this.fileWrite(plan.projectId, plan.path, plan.after, plan.expectedHash);
    else if (
      this.fileRead(plan.projectId, plan.path).hash !== plan.expectedHash
    )
      throw Error("The file changed; prepare the plan again");
    this._featurePlans.delete(id);
    this.data.runs.push({
      id: randomUUID(),
      projectId: plan.projectId,
      type: "package",
      name: plan.type,
      version: plan.version,
      status: "passed",
      model: false,
      startedAt: new Date(plan.createdAt).toISOString(),
      finishedAt: new Date().toISOString(),
      output:
        plan.before === plan.after
          ? "No change needed"
          : plan.path + " the reviewed plan was applied to the file",
    });
    return this.save();
  },
  projectCheck(projectId) {
    const project = this.project(projectId),
      checks = [];
    for (const name of ["package.json", "arkelab.project.json"]) {
      const file = path.join(project.path, name);
      if (!fs.existsSync(file)) {
        checks.push({
          file: name,
          status: "not-applicable",
          detail: "File missing; not treated as required",
        });
        continue;
      }
      try {
        JSON.parse(this.fileRead(projectId, name).content);
        checks.push({
          file: name,
          status: "passed",
          detail: "JSON syntax is valid",
        });
      } catch (e) {
        checks.push({ file: name, status: "failed", detail: e.message });
      }
    }
    const record = {
      id: randomUUID(),
      projectId,
      type: "control",
      name: "Project JSON syntax check",
      version: "1.0.0",
      model: false,
      status: checks.some((c) => c.status === "failed") ? "failed" : "passed",
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      output: JSON.stringify(checks, null, 2),
    };
    this.data.runs.push(record);
    return this.save();
  },
};
