const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const digest = (s) => createHash("sha256").update(s).digest("hex");
function render(name, version) {
  if (
    typeof name !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,49}$/.test(name) ||
    !["1.0.0", "1.1.0"].includes(version)
  )
    throw Error("Template parameter or version not supported");
  const files = {
    "index.html": `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${name}</title><style>body{margin:0;background:#191918;color:#e9e6df;font:20px system-ui;display:grid;place-content:center;min-height:100vh}h1{font-size:64px;letter-spacing:-.04em}a{color:#d6a584}</style><main><p>A fresh start.</p><h1>${name}</h1><p>Made with ArkeLab. Bring your idea to life.</p></main></html>`,
    "README.md": `# ${name}\n\nOpen index.html in a browser. No model or dependencies required.\n`,
  };
  if (version === "1.1.0") {
    files["index.html"] = files["index.html"].replace(
      "<main>",
      '<main id="content" aria-label="Main content">',
    );
    files["README.md"] +=
      "\n## Accessibility\n\nThe main content region is named. Review the headings and links together with the content before publishing.\n";
  }
  return files;
}
async function merge(folder, local, base, incoming) {
  if (local === base) return { merged: incoming, conflict: false };
  if (incoming === base || local === incoming)
    return { merged: local, conflict: false };
  fs.mkdirSync(folder, { recursive: true });
  const temp = fs.mkdtempSync(path.join(folder, "merge-"));
  const names = ["local", "base", "incoming"].map((n) => path.join(temp, n));
  try {
    [local, base, incoming].forEach((s, i) =>
      fs.writeFileSync(names[i], s, { flag: "wx" }),
    );
    try {
      const { stdout } = await run(
        "git",
        [
          "merge-file",
          "-p",
          "--diff3",
          "-L",
          "Local",
          "-L",
          "Base",
          "-L",
          "New version",
          ...names,
        ],
        { windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024 },
      );
      return { merged: stdout, conflict: false };
    } catch (e) {
      if (
        typeof e.code === "number" &&
        e.code > 0 &&
        e.code < 128 &&
        typeof e.stdout === "string"
      )
        return { merged: e.stdout, conflict: true };
      throw Error(
        "The three-way merge did not run; check the Git installation",
      );
    }
  } finally {
    for (const file of names) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(temp);
  }
}
module.exports = {
  mergeText(folder, local, base, incoming) {
    return merge(folder, local, base, incoming);
  },
  async templateUpdatePlan(projectId) {
    this.project(projectId);
    const manifest = this.fileRead(projectId, "arkelab.project.json");
    const metadata = JSON.parse(manifest.content);
    if (
      metadata.schema !== 1 ||
      metadata.template !== "arke.landing" ||
      metadata.version !== "1.0.0"
    )
      throw Error(
        "This update is for arke.landing 1.0.0 → 1.1.0; it is not applied to a current or different template",
      );
    const base = render(metadata.parameters?.name, metadata.version),
      incoming = render(metadata.parameters?.name, "1.1.0");
    const files = [];
    for (const name of Object.keys(base)) {
      const file = this.fileRead(projectId, name);
      if (file.content.includes("\0"))
        throw Error("A binary file cannot be merged");
      files.push({
        path: name,
        base: base[name],
        local: file.content,
        incoming: incoming[name],
        expectedHash: file.hash,
        ...(await merge(
          path.join(path.dirname(this.file), "merge-temp"),
          file.content,
          base[name],
          incoming[name],
        )),
      });
    }
    const plan = {
      id: randomUUID(),
      projectId,
      from: metadata.version,
      to: "1.1.0",
      createdAt: Date.now(),
      files,
      manifestHash: manifest.hash,
      manifestBefore: manifest.content,
      manifestAfter: JSON.stringify({ ...metadata, version: "1.1.0" }, null, 2),
    };
    plan.hash = digest(JSON.stringify(plan));
    this._templatePlans ||= new Map();
    if (this._templatePlans.size > 20) this._templatePlans.clear();
    this._templatePlans.set(plan.id, plan);
    return plan;
  },
  templateUpdateApply(id, hash, resolutions = {}) {
    const plan = this._templatePlans?.get(id);
    if (!plan || plan.hash !== hash || Date.now() - plan.createdAt > 15 * 60000)
      throw Error("Prepare the update plan again");
    const changes = plan.files.map((f) => {
      let after = f.merged;
      if (f.conflict) {
        const choice = resolutions[f.path];
        if (choice?.mode === "local") after = f.local;
        else if (choice?.mode === "incoming") after = f.incoming;
        else if (
          choice?.mode === "manual" &&
          typeof choice.content === "string" &&
          !/^(<<<<<<<|\|\|\|\|\|\|\||=======|>>>>>>>)/m.test(choice.content)
        )
          after = choice.content;
        else throw Error(f.path + " resolve the conflict explicitly");
      }
      if (Buffer.byteLength(after) > 256 * 1024)
        throw Error("The resolution exceeds the file limit");
      return {
        path: f.path,
        before: f.local,
        after,
        expectedHash: f.expectedHash,
      };
    });
    changes.push({
      path: "arkelab.project.json",
      before: plan.manifestBefore,
      after: plan.manifestAfter,
      expectedHash: plan.manifestHash,
    });
    const record = this.templateTransaction(plan.projectId, changes, {
      from: plan.from,
      to: plan.to,
      type: "update",
    });
    this._templatePlans.delete(id);
    return record;
  },
  templateTransaction(projectId, changes, values) {
    for (const c of changes)
      if (this.fileRead(projectId, c.path).hash !== c.expectedHash)
        throw Error(
          c.path + " changed after the plan; no update was made",
        );
    this.data.templateUpdates ||= [];
    const record = {
      id: randomUUID(),
      projectId,
      ...values,
      status: "applying",
      createdAt: new Date().toISOString(),
      changes,
    };
    this.data.templateUpdates.push(record);
    this.save(); // Private recovery journal survives process failure; never exported as team catalog.
    try {
      for (const c of changes) {
        if (c.before !== c.after)
          this.fileWrite(projectId, c.path, c.after, c.expectedHash);
      }
      record.status = "applied";
    } catch (e) {
      record.status = "interrupted";
      record.error = e.message;
      this.save();
      throw Error(
        "The update was interrupted; the private recovery record was kept. Review the rollback plan: " +
          e.message,
      );
    }
    return this.save();
  },
  templateRollbackPlan(projectId, updateId) {
    const record = this.data.templateUpdates?.find(
      (r) => r.id === updateId && r.projectId === projectId,
    );
    if (
      !record ||
      !["applied", "interrupted", "applying"].includes(record.status) ||
      record.type === "rollback"
    )
      throw Error("No undoable update found");
    const changes = record.changes.map((c) => {
      const current = this.fileRead(projectId, c.path);
      if (current.content !== c.after && current.content !== c.before)
        throw Error(
          c.path + " was edited after the update; cannot be undone automatically",
        );
      return {
        path: c.path,
        before: current.content,
        after: c.before,
        expectedHash: current.hash,
      };
    });
    const plan = {
      id: randomUUID(),
      projectId,
      updateId,
      type: "rollback",
      changes,
      createdAt: Date.now(),
    };
    plan.hash = digest(JSON.stringify(plan));
    this._rollbackPlans ||= new Map();
    this._rollbackPlans.set(plan.id, plan);
    return plan;
  },
  templateRollbackApply(id, hash) {
    const plan = this._rollbackPlans?.get(id);
    if (!plan || plan.hash !== hash || Date.now() - plan.createdAt > 15 * 60000)
      throw Error("Prepare the rollback plan again");
    const result = this.templateTransaction(plan.projectId, plan.changes, {
      type: "rollback",
      updateId: plan.updateId,
    });
    this.data.templateUpdates.find((r) => r.id === plan.updateId).status =
      "rolled-back";
    this._rollbackPlans.delete(id);
    return this.save();
  },
};
