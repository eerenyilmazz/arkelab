// Electron exposes ASAR as a virtual directory; package integrity needs the real archive bytes.
const fs = process.versions.electron
  ? require("original-fs")
  : require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const hashFile = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
class DevelopmentReleases {
  constructor(root, launch = spawn) {
    this.root = path.join(root, "development-releases");
    fs.mkdirSync(this.root, { recursive: true });
    this.file = path.join(this.root, "registry.json");
    this.launch = launch;
    this.data = fs.existsSync(this.file)
      ? JSON.parse(fs.readFileSync(this.file, "utf8"))
      : { schema: 1, builds: [], selections: [], selectedId: null };
    if (this.data.schema !== 1)
      throw Error("The development build record schema is not supported");
  }
  save() {
    fs.writeFileSync(this.file + ".tmp", JSON.stringify(this.data, null, 2));
    fs.renameSync(this.file + ".tmp", this.file);
    return this.data;
  }
  register(executable, label) {
    if (process.platform !== "win32")
      throw Error("The package record was verified on Windows in this version");
    const exe = fs.realpathSync(executable),
      archive = path.join(path.dirname(exe), "resources", "app.asar");
    if (
      !/ArkeLab[^\\/]*\.exe$/i.test(path.basename(exe)) ||
      !fs.statSync(exe).isFile() ||
      !fs.existsSync(archive) ||
      !fs.statSync(archive).isFile()
    )
      throw Error("The ArkeLab win-unpacked package and resources/app.asar are required");
    if (typeof label !== "string" || !label.trim() || label.length > 80)
      throw Error("Version tag required");
    const exeHash = hashFile(exe),
      archiveHash = hashFile(archive);
    const same = this.data.builds.find(
      (b) =>
        b.exe === exe && b.exeHash === exeHash && b.archiveHash === archiveHash,
    );
    if (same) return this.data;
    const id = randomUUID(),
      dataDir = path.join(this.root, "data", id);
    this.data.builds.push({
      id,
      label: label.trim(),
      exe,
      archive,
      exeHash,
      archiveHash,
      dataDir,
      registeredAt: new Date().toISOString(),
      tested: false,
      reviewed: false,
    });
    return this.save();
  }
  build(id) {
    const b = this.data.builds.find((b) => b.id === id);
    if (
      !b ||
      hashFile(b.exe) !== b.exeHash ||
      hashFile(b.archive) !== b.archiveHash
    )
      throw Error(
        "The package changed or was removed after recording; record it again and review",
      );
    return b;
  }
  async start(id) {
    const b = this.build(id);
    fs.mkdirSync(b.dataDir, { recursive: true });
    // Fresh data per immutable build: no in-place migration or implicit copy of personal data.
    const childEnv = {
      ...process.env,
      ARKELAB_DATA_DIR: b.dataDir,
      ARKELAB_PREVIEW_LABEL: b.label,
    };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const child = this.launch(b.exe, [], {
      cwd: path.dirname(b.exe),
      windowsHide: true,
      detached: true,
      stdio: "ignore",
      env: childEnv,
    });
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    child.unref();
    b.lastLaunchedAt = new Date().toISOString();
    b.lastPid = child.pid;
    return this.save();
  }
  seedMigrationBackup(id, snapshot, profileName) {
    const b = this.build(id);
    if (b.lastLaunchedAt || fs.existsSync(b.dataDir))
      throw Error(
        "Preview data already exists; a backup is not written over it. Use a separate package record",
      );
    if (
      !snapshot ||
      ![1, 2].includes(snapshot.schema) ||
      !Array.isArray(snapshot.projects) ||
      !Array.isArray(snapshot.tasks)
    )
      throw Error("A pre-migration backup of schema 1/2 is required for the old version");
    const data = JSON.parse(JSON.stringify(snapshot));
    data.sessions = [];
    data.integrations = [];
    data.scans = {};
    data.runs = (data.runs || []).map(({ output, ...r }) => ({
      ...r,
      status: r.status === "running" ? "interrupted" : r.status,
    }));
    data.workflows = (data.workflows || []).map((w) => ({
      ...w,
      automatic: false,
      status: w.status === "running" ? "failed" : w.status,
    }));
    data.preferences = { ...data.preferences, agentTools: false };
    fs.mkdirSync(b.dataDir, { recursive: true });
    fs.writeFileSync(
      path.join(b.dataDir, "state.json"),
      JSON.stringify(data, null, 2),
      { flag: "wx" },
    );
    fs.writeFileSync(
      path.join(b.dataDir, "profiles.json"),
      JSON.stringify(
        {
          schema: 1,
          activeId: "default",
          profiles: [
            {
              id: "default",
              name: (profileName || "Pre-migration") + " · rollback copy",
              createdAt: new Date().toISOString(),
            },
          ],
        },
        null,
        2,
      ),
      { flag: "wx" },
    );
    b.seededFromMigration = {
      schema: data.schema,
      at: new Date().toISOString(),
    };
    return this.save();
  }
  review(id, values) {
    const b = this.build(id);
    if (
      typeof values.tested !== "boolean" ||
      typeof values.reviewed !== "boolean" ||
      typeof values.note !== "string" ||
      values.note.trim().length < 5 ||
      values.note.length > 2000
    )
      throw Error("A test, review statement and concrete result note are required");
    if (!b.lastLaunchedAt) throw Error("Open a preview with separate data first");
    Object.assign(b, {
      tested: values.tested,
      reviewed: values.reviewed,
      note: values.note.trim(),
      reviewedAt: new Date().toISOString(),
      evidence: "user-declared",
    });
    return this.save();
  }
  select(id) {
    const b = this.build(id);
    if (!b.tested || !b.reviewed)
      throw Error("A test and review statement are required for a personal selection");
    if (this.data.selectedId === id) return this.data;
    this.data.selections.push({
      id: randomUUID(),
      previousId: this.data.selectedId,
      selectedId: id,
      at: new Date().toISOString(),
    });
    this.data.selectedId = id;
    return this.save();
  }
  rollback() {
    const prior = [...this.data.selections]
      .reverse()
      .find((s) => s.selectedId === this.data.selectedId && s.previousId);
    if (!prior) throw Error("No previous personal selection");
    this.build(prior.previousId);
    const current = this.data.selectedId;
    this.data.selectedId = prior.previousId;
    this.data.selections.push({
      id: randomUUID(),
      previousId: current,
      selectedId: prior.previousId,
      rollbackOf: prior.id,
      at: new Date().toISOString(),
    });
    return this.save();
  }
}
Object.assign(DevelopmentReleases.prototype, require("./personal-launcher.cjs"));
module.exports = { DevelopmentReleases };
