import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  { Services } = require("../electron/services.cjs"),
  toml = require("@iarna/toml");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "arke-daily-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source"),
    dest = path.join(root, "dest");
  fs.mkdirSync(source);
  fs.mkdirSync(dest);
  const s = new Services(path.join(root, "private/state.json")),
    p = s.addProject(source),
    target = s.addProject(dest);
  return { root, source, dest, s, p, target };
}
test("snapshot keeps literal template syntax and copies more than thirty source files without executing project scripts", (t) => {
  const { source, dest, s, p, target } = fixture(t);
  for (let i = 0; i < 40; i++)
    fs.writeFileSync(path.join(source, `file-${i}.md`), "# {{literal}} " + i);
  fs.writeFileSync(path.join(source, ".env"), "SECRET=not-exported");
  const result = s.reuseCapture(p.id, {
    mode: "snapshot",
    name: "Complete source",
    allFiles: true,
  });
  assert.equal(result.draft.files.length, 40);
  assert.deepEqual(result.draft.parameters, {});
  s.bundleSave(result.draft);
  const plan = s.reusePlan(target.id, result.draft.id, "1.0.0");
  assert.equal(plan.source.model, false);
  assert.equal(fs.readdirSync(dest).length, 0);
  s.filesApply(plan.id, plan.hash);
  assert.equal(
    fs.readFileSync(path.join(dest, "file-3.md"), "utf8"),
    "# {{literal}} 3",
  );
  assert.ok(!fs.existsSync(path.join(dest, ".env")));
});
test("parameter template asks for new values through exported script and refuses an existing destination", async (t) => {
  const { root, source, s, p } = fixture(t);
  fs.writeFileSync(
    path.join(source, "README.md"),
    "# Acme Studio\nApp owned by Acme Studio",
  );
  fs.writeFileSync(
    path.join(source, "config.json"),
    JSON.stringify({ company: "Acme Studio", literal: "{{vueName}}" }),
  );
  const result = s.reuseCapture(p.id, {
    mode: "template",
    name: "Company starter",
    allFiles: true,
    parameters: { companyName: { type: "string", default: "Acme Studio" } },
  });
  assert.match(result.draft.files[0].content, /\{\{companyName\}\}/);
  s.bundleSave(result.draft);
  const script = path.join(root, "generate.cjs");
  fs.writeFileSync(script, s.reuseScript(result.draft.id, "1.0.0"));
  const output = path.join(root, "generated");
  const execute = (destination) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [script], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      let text = "",
        askedDestination = false,
        askedCompany = false;
      const timer = setTimeout(() => {
        child.kill();
        reject(Error("Generator timeout"));
      }, 5000);
      child.stdout.on("data", (chunk) => {
        text += chunk;
        if (text.includes("full path") && !askedDestination) {
          askedDestination = true;
          child.stdin.write(destination + "\n");
        }
        if (text.includes("companyName [") && !askedCompany) {
          askedCompany = true;
          child.stdin.write("Arke Company\n");
        }
      });
      child.stderr.on("data", (chunk) => (text += chunk));
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve({ code, text });
      });
      child.on("error", reject);
    });
  const executed = await execute(output);
  assert.equal(executed.code, 0, executed.text);
  assert.equal(
    fs.readFileSync(path.join(output, "README.md"), "utf8"),
    "# Arke Company\nApp owned by Arke Company",
  );
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(output, "config.json"), "utf8")),
    { company: "Arke Company", literal: "{{vueName}}" },
  );
  assert.equal((await execute(output)).code, 1);
  assert.equal(
    fs.readFileSync(path.join(output, "README.md"), "utf8"),
    "# Arke Company\nApp owned by Arke Company",
  );
});
test("reuse detects stale targets and presents existing content as an explicit conflict", (t) => {
  const { s, p, target, source, dest } = fixture(t);
  fs.writeFileSync(path.join(source, "README.md"), "incoming");
  fs.writeFileSync(path.join(dest, "README.md"), "personal");
  const { draft } = s.reuseCapture(p.id, {
    mode: "snapshot",
    name: "source",
    allFiles: true,
  });
  s.bundleSave(draft);
  const plan = s.reusePlan(target.id, draft.id, draft.version);
  assert.equal(plan.files[0].conflict, true);
  assert.throws(() => s.filesApply(plan.id, plan.hash), /conflict/);
  fs.writeFileSync(path.join(dest, "README.md"), "edited later");
  assert.throws(
    () =>
      s.filesApply(plan.id, plan.hash, { "README.md": { mode: "incoming" } }),
    /changed/,
  );
  assert.equal(
    fs.readFileSync(path.join(dest, "README.md"), "utf8"),
    "edited later",
  );
});
test("AI settings preserve unrelated fields, require a fresh plan, backup before changes, and rollback exactly", (t) => {
  const { source, s, p } = fixture(t);
  fs.mkdirSync(path.join(source, ".claude"));
  const config = path.join(source, ".claude/settings.json");
  const original = JSON.stringify(
    { permissions: { deny: ["Bash(rm *)"] }, theme: "dark" },
    null,
    2,
  );
  fs.writeFileSync(config, original);
  const args = {
    provider: "claude",
    kind: "hook",
    event: "PostToolUse",
    matcher: "Write|Edit",
    command: "node check.cjs",
  };
  const stale = s.aiToolsPlan(p.id, args);
  fs.writeFileSync(config, original + "\n");
  assert.throws(() => s.aiToolsApply(stale.id, stale.hash), /changed/);
  const plan = s.aiToolsPlan(p.id, args);
  s.aiToolsApply(plan.id, plan.hash);
  const result = JSON.parse(fs.readFileSync(config, "utf8"));
  assert.deepEqual(result.permissions, { deny: ["Bash(rm *)"] });
  assert.equal(result.hooks.PostToolUse[0].hooks[0].command, "node check.cjs");
  const rollback = s.aiToolsRollback();
  s.aiToolsApply(rollback.id, rollback.hash);
  assert.equal(fs.readFileSync(config, "utf8"), original + "\n");
  assert.equal(s.aiToolsList(p.id, "claude").hooks.length, 0);
});
test("MCP adapters write Claude/Gemini HTTP and Codex TOML without launching a server; Gemini timeout uses milliseconds", (t) => {
  const { source, s, p } = fixture(t);
  for (const provider of ["claude", "codex", "gemini"]) {
    const plan = s.aiToolsPlan(p.id, {
      provider,
      kind: "mcp",
      name: "docs",
      transport: "http",
      url: "https://example.org/mcp",
    });
    s.aiToolsApply(plan.id, plan.hash);
    assert.equal(s.aiToolsList(p.id, provider).servers[0].name, "docs");
    const hook = s.aiToolsPlan(p.id, {
      provider,
      kind: "hook",
      event: "SessionStart",
      matcher: "",
      command: "node log.cjs",
    });
    s.aiToolsApply(hook.id, hook.hash);
  }
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(source, ".mcp.json"), "utf8"))
      .mcpServers.docs.type,
    "http",
  );
  assert.equal(
    toml.parse(fs.readFileSync(path.join(source, ".codex/config.toml"), "utf8"))
      .mcp_servers.docs.url,
    "https://example.org/mcp",
  );
  assert.equal(
    JSON.parse(
      fs.readFileSync(path.join(source, ".gemini/settings.json"), "utf8"),
    ).hooks.SessionStart[0].hooks[0].timeout,
    30000,
  );
  assert.throws(
    () =>
      s.aiToolsPlan(p.id, {
        provider: "claude",
        kind: "mcp",
        name: "docs",
        transport: "http",
        url: "https://example.org/mcp?token=secret",
      }),
    /token/,
  );
});
test("local skill import includes supporting scripts, blocks symlink escapes and never invokes them", (t) => {
  const { root, source, s, p } = fixture(t),
    skill = path.join(root, "fixture-skill");
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(skill, "SKILL.md"),
    "---\nname: fixture-review\ndescription: Review source\n---\nRead references.",
  );
  fs.writeFileSync(
    path.join(skill, "scripts/check.py"),
    'raise RuntimeError("must not execute")',
  );
  const plan = s.aiSkillImport(p.id, "codex", skill);
  assert.equal(plan.files.length, 2);
  s.aiToolsApply(plan.id, plan.hash);
  assert.equal(s.aiToolsList(p.id, "codex").skills[0].name, "fixture-review");
  assert.match(
    fs.readFileSync(
      path.join(source, ".agents/skills/fixture-review/scripts/check.py"),
      "utf8",
    ),
    /must not execute/,
  );
  fs.mkdirSync(path.join(source, ".claude"));
  fs.symlinkSync(
    root,
    path.join(source, ".claude/skills"),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.throws(
    () =>
      s.aiToolsPlan(p.id, {
        provider: "claude",
        kind: "skill",
        name: "new-skill",
        content: "---\nname: new-skill\ndescription: text\n---\nbody",
      }),
    /link/,
  );
});
test("Git workspace separates partial staged changes and returns the selected file diff", async (t) => {
  const { s, p, source } = fixture(t);
  const git = (args) =>
    execFileSync("git", args, {
      cwd: source,
      windowsHide: true,
      encoding: "utf8",
    });
  git(["-c", "init.templateDir=", "init"]);
  git(["config", "user.name", "Arke fixture"]);
  git(["config", "user.email", "fixture@example.invalid"]);
  fs.writeFileSync(path.join(source, "file.txt"), "base\n");
  git(["add", "file.txt"]);
  git(["commit", "-m", "base"]);
  fs.writeFileSync(path.join(source, "file.txt"), "staged\n");
  git(["add", "file.txt"]);
  fs.writeFileSync(path.join(source, "file.txt"), "working\n");
  const result = await s.gitSummary(p.id);
  assert.equal(result.files[0].status, "MM");
  assert.equal(result.files[0].staged, true);
  assert.match(await s.gitFileDiff(p.id, "file.txt", true), /\+staged/);
  assert.match(await s.gitFileDiff(p.id, "file.txt", false), /\+working/);
  for(const folder of ['arkelab-profile','arkelab-team','new-source'])fs.mkdirSync(path.join(source,folder));
  fs.writeFileSync(path.join(source,'arkelab-profile/layout.json'),'{}');
  fs.writeFileSync(path.join(source,'arkelab-team/members.json'),'{}');
  fs.writeFileSync(path.join(source,'new-source/file.txt'),'new code');
  const visible=await s.gitSummary(p.id);
  assert.ok(visible.files.some(file=>file.path==='new-source/file.txt'));
  assert.ok(!visible.files.some(file=>/^arkelab-(profile|team)/.test(file.path)));
  assert.match(await s.gitFileDiff(p.id,'new-source/file.txt',false),/new code/);
  await assert.rejects(s.gitFileDiff(p.id,'arkelab-profile/layout.json',false),/not in the change list/);
  assert.throws(
    () =>
      s.aiToolsPlan(p.id, {
        provider: "codex",
        kind: "skill",
        name: "../escape",
        content: "bad",
      }),
    /name/,
  );
});
