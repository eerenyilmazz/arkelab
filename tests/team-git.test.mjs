import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Services } = require("../electron/services.cjs");
test("Git catalog fetch never activates definitions or executes hooks and planned writes reject stale changes", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-team-"));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("arke-team-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const remote = path.join(root, "remote"),
    local = path.join(root, "local");
  fs.mkdirSync(remote);
  const git = (cwd, ...args) =>
    execFileSync("git", args, { cwd, windowsHide: true, stdio: "pipe" });
  git(remote, "init", "-b", "main");
  git(remote, "config", "user.name", "Arke Test");
  git(remote, "config", "user.email", "test@example.invalid");
  const content = {
    schema: 1,
    packages: [
      { id: "pkg", name: "Info", version: "1.0.0", content: "content", description: "" },
    ],
  };
  fs.writeFileSync(
    path.join(remote, "arkelab-catalog.json"),
    JSON.stringify(content),
  );
  git(remote, "add", "arkelab-catalog.json");
  git(remote, "commit", "-m", "catalog");
  git(root, "clone", remote, local);
  fs.writeFileSync(
    path.join(local, ".git", "hooks", "reference-transaction"),
    "#!/bin/sh\nexit 99\n",
    { mode: 0o755 },
  );
  fs.writeFileSync(path.join(remote, "README.md"), "new remote commit");
  git(remote, "add", "README.md");
  git(remote, "commit", "-m", "remote-update");
  const s = new Services(path.join(root, "private", "state.json"));
  await s.teamConnect(local, "main");
  await s.teamDownload();
  assert.ok(!s.data.packages.some((p) => p.id === "pkg"));
  assert.ok(s.data.incoming.some((p) => p.item.id === "pkg"));
  assert.equal(s.data.team.remoteCommit.length, 40);
  s.catalogAccept(s.data.incoming.find((p) => p.item.id === "pkg").id);
  assert.ok(s.data.packages.some((p) => p.id === "pkg"));
  const plan = s.teamPlan();
  fs.appendFileSync(path.join(local, "arkelab-catalog.json"), "\n");
  assert.throws(() => s.teamWrite(plan.hash));
  const fresh = s.teamPlan();
  s.teamWrite(fresh.hash);
  assert.equal(
    JSON.parse(
      fs.readFileSync(path.join(local, "arkelab-catalog.json"), "utf8"),
    ).schema,
    1,
  );
  assert.equal(
    git(local, "log", "--format=%s", "-1").toString().trim(),
    "catalog",
  );
});
