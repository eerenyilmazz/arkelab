const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { scopedPath } = require("./project-tools.cjs");
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function readOptional(s, projectId, relative) {
  const root = fs.realpathSync(s.project(projectId).path);
  const target = s.fileTarget(projectId, relative, true);
  let current = target;
  while (current !== root) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error(
        "File operations don't change symbolic links; choose the real source path",
      );
    const parent = path.dirname(current);
    if (parent === current) throw Error("The file is not in the project scope");
    current = parent;
  }
  try {
    return s.fileRead(projectId, relative);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    s.fileTarget(projectId, relative, true);
    return { path: relative, content: null, hash: null };
  }
}
module.exports = {
  fileOptional(projectId, relative) {
    return readOptional(this, projectId, relative);
  },
  filesPlan(projectId, effects, source) {
    this.project(projectId);
    if (!Array.isArray(effects) || !effects.length || effects.length > 1000)
      throw Error("The file plan must have 1–1000 effects");
    const seen = new Set();
    let size = 0;
    const files = effects.map((e) => {
      const file = readOptional(this, projectId, e.path),
        key = process.platform === "win32" ? e.path.toLowerCase() : e.path;
      if (seen.has(key)) throw Error("The same file cannot be planned twice");
      seen.add(key);
      if (
        e.after !== null &&
        (typeof e.after !== "string" || Buffer.byteLength(e.after) > 256000)
      )
        throw Error("File content must be within the 256KB limit");
      if (Object.hasOwn(e, "expectedHash") && e.expectedHash !== file.hash)
        throw Error("The file changed while the plan was prepared; review it again");
      size +=
        Buffer.byteLength(e.after || "") +
        Buffer.byteLength(file.content || "");
      return {
        path: e.path,
        before: file.content,
        after: e.after,
        expectedHash: file.hash,
        ...(e.conflict
          ? { conflict: true, incoming: e.incoming, base: e.base }
          : {}),
      };
    });
    if (size > 32 * 1024 * 1024) throw Error("The file plan exceeds the total limit");
    const plan = {
      id: randomUUID(),
      projectId,
      source,
      files,
      createdAt: Date.now(),
    };
    plan.hash = digest(plan);
    this._filesPlans ||= new Map();
    if (this._filesPlans.size > 30) this._filesPlans.clear();
    this._filesPlans.set(plan.id, plan);
    return plan;
  },
  filesApply(id, fingerprint, resolutions = {}) {
    const plan = this._filesPlans?.get(id);
    if (
      !plan ||
      plan.hash !== fingerprint ||
      Date.now() - plan.createdAt > 15 * 60000
    )
      throw Error("Prepare the file plan again");
    const changes = plan.files.map((f) => {
      let after = f.after;
      if (f.conflict) {
        const choice = resolutions[f.path];
        if (choice?.mode === "local") after = f.before;
        else if (choice?.mode === "incoming") after = f.incoming;
        else if (
          choice?.mode === "manual" &&
          typeof choice.content === "string" &&
          !/^(<<<<<<<|\|\|\|\|\|\|\||=======|>>>>>>>)/m.test(choice.content)
        )
          after = choice.content;
        else throw Error(f.path + " conflict needs an explicit resolution");
      }
      if (
        after !== null &&
        (typeof after !== "string" || Buffer.byteLength(after) > 256000)
      )
        throw Error("The resolution exceeds the file size limit");
      return {
        path: f.path,
        before: f.before,
        after,
        expectedHash: f.expectedHash,
      };
    });
    if (plan.source?.kind !== "rollback")
      for (const c of changes)
        if (
          c.path.endsWith(".json") &&
          c.after !== null &&
          c.after !== c.before
        )
          JSON.parse(c.after);
    for (const c of changes)
      if (readOptional(this, plan.projectId, c.path).hash !== c.expectedHash)
        throw Error(c.path + " changed after the plan; no file was written");
    const journal = {
      id: randomUUID(),
      projectId: plan.projectId,
      source: plan.source,
      status: "applying",
      createdAt: new Date().toISOString(),
      changes,
    };
    this.data.fileTransactions.push(journal);
    this.save();
    try {
      const root = this.project(plan.projectId).path;
      for (const c of changes) {
        if (c.before === c.after) continue;
        const target = this.fileTarget(plan.projectId, c.path, true);
        if (c.after === null) {
          if (this.fileRead(plan.projectId, c.path).hash !== c.expectedHash)
            throw Error("The file to delete changed");
          fs.unlinkSync(target);
        } else {
          const relativeParent = path.relative(root, path.dirname(target)),
            parts = relativeParent ? relativeParent.split(path.sep) : [];
          let current = root;
          for (const part of parts) {
            current = path.join(current, part);
            if (!fs.existsSync(current)) fs.mkdirSync(current);
            scopedPath(
              root,
              path.relative(root, path.join(current, "validation.txt")),
              true,
            );
          }
          this.fileWrite(plan.projectId, c.path, c.after, c.expectedHash);
        }
      }
      journal.status = "applied";
      journal.finishedAt = new Date().toISOString();
      if (changes.some((c) => c.path === "arkelab.project.json")) {
        const content = changes.find(
          (c) => c.path === "arkelab.project.json",
        ).after;
        const source = content ? JSON.parse(content).taskSource : null;
        this.project(plan.projectId).taskSource = [
          "local",
          "jira",
          "mixed",
        ].includes(source)
          ? source
          : "mixed";
      }
      if (plan.source?.rollbackOf) {
        const original = this.data.fileTransactions.find(
          (r) => r.id === plan.source.rollbackOf,
        );
        if (original) original.status = "rolled-back";
      }
      this._filesPlans.delete(id);
      return this.save();
    } catch (e) {
      journal.status = "interrupted";
      journal.error = e.message;
      this.save();
      throw Error("The file operation was interrupted; the recovery record was kept: " + e.message);
    }
  },
  filesRollbackPlan(projectId, transactionId) {
    this.project(projectId);
    const record = this.data.fileTransactions.find(
      (r) => r.id === transactionId && r.projectId === projectId,
    );
    if (
      !record ||
      !["applied", "applying", "interrupted"].includes(record.status) ||
      record.source?.rollbackOf
    )
      throw Error("No undoable record found");
    const effects = record.changes.map((c) => {
      const current = readOptional(this, projectId, c.path);
      if (current.content !== c.before && current.content !== c.after)
        throw Error(c.path + " changed afterwards; cannot be undone automatically");
      return { path: c.path, after: c.before, expectedHash: current.hash };
    });
    return this.filesPlan(projectId, effects, {
      kind: "rollback",
      rollbackOf: record.id,
    });
  },
};
