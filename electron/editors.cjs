const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
function candidates(env = process.env, platform = process.platform) {
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || "",
      pf = env.ProgramFiles || "C:\\Program Files";
    return [
      {
        id: "vscode",
        name: "VS Code",
        paths: [
          path.join(local, "Programs", "Microsoft VS Code", "Code.exe"),
          path.join(pf, "Microsoft VS Code", "Code.exe"),
        ],
      },
      {
        id: "cursor",
        name: "Cursor",
        paths: [path.join(local, "Programs", "cursor", "Cursor.exe")],
      },
      {
        id: "codium",
        name: "VSCodium",
        paths: [
          path.join(local, "Programs", "VSCodium", "VSCodium.exe"),
          path.join(pf, "VSCodium", "VSCodium.exe"),
        ],
      },
    ];
  }
  return [
    {
      id: "vscode",
      name: "VS Code",
      paths:
        platform === "darwin"
          ? ["/Applications/Visual Studio Code.app/Contents/MacOS/Electron"]
          : ["/usr/share/code/code", "/usr/bin/code"],
    },
    {
      id: "cursor",
      name: "Cursor",
      paths:
        platform === "darwin"
          ? ["/Applications/Cursor.app/Contents/MacOS/Cursor"]
          : ["/usr/bin/cursor"],
    },
    {
      id: "codium",
      name: "VSCodium",
      paths:
        platform === "darwin"
          ? ["/Applications/VSCodium.app/Contents/MacOS/Electron"]
          : ["/usr/share/codium/codium", "/usr/bin/codium"],
    },
  ];
}
class Editors {
  constructor(services, launch = spawn, known = candidates()) {
    this.services = services;
    this.launch = launch;
    this.known = known;
  }
  detected() {
    return this.known.map((editor) => ({
      ...editor,
      exe: editor.paths.find((file) => {
        try {
          return path.isAbsolute(file) && fs.statSync(file).isFile();
        } catch {
          return false;
        }
      }),
    }));
  }
  list() {
    return {
      editors: this.detected().map(({ id, name, exe }) => ({
        id,
        name,
        installed: !!exe,
      })),
      preference: this.services.data.preferences.editor || {
        id: "auto",
        mode: "new",
      },
    };
  }
  save(id, mode) {
    if (
      !["auto", "vscode", "cursor", "codium"].includes(id) ||
      !["new", "reuse"].includes(mode)
    )
      throw Error("Invalid IDE preference");
    this.services.data.preferences.editor = { id, mode };
    return this.services.save();
  }
  async open(projectId, options = {}) {
    const s = this.services,
      p = s.project(projectId),
      pref = s.data.preferences.editor || { id: "auto", mode: "new" },
      id = options.editorId || pref.id;
    const editor =
      id === "auto"
        ? this.detected().find((editor) => editor.exe)
        : this.detected().find((editor) => editor.id === id && editor.exe);
    if (!editor)
      throw Error(
        "The selected IDE was not found. Check installations on the IDE screen or choose another editor.",
      );
    const root = fs.realpathSync(p.path),
      args = [pref.mode === "reuse" ? "--reuse-window" : "--new-window", root];
    if (options.path) {
      const line = options.line ?? 1,
        column = options.column ?? 1;
      if (
        !Number.isInteger(line) ||
        line < 1 ||
        line > 10000000 ||
        !Number.isInteger(column) ||
        column < 1 ||
        column > 100000
      )
        throw Error("Invalid file location");
      args.push(
        "--goto",
        `${s.fileTarget(projectId, options.path)}:${line}:${column}`,
      );
    }
    const env = { ...process.env };
    for (const key of Object.keys(env))
      if (key.startsWith("ARKELAB_") || key === "ELECTRON_RUN_AS_NODE")
        delete env[key];
    const child = this.launch(editor.exe, args, {
      cwd: root,
      env,
      shell: false,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    child.unref();
    return { editor: editor.name, requested: true };
  }
}
module.exports = { Editors, candidates };
