import { _electron as electron } from "playwright";
import { installStateWait } from "../wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const artifacts = path.resolve(".test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const root = fs.mkdtempSync(path.join(artifacts, "terminal-first-ui-")),
  team = path.join(root, "team"),
  source = path.join(root, "owner-source"),
  memberSource = path.join(root, "member-source");
fs.mkdirSync(team);
fs.mkdirSync(source);
const git = (args, cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8", windowsHide: true });
git(["-c", "init.templateDir=", "init"], team);
git(["-c", "init.templateDir=", "init"], source);
git(["config", "user.name", "Fixture"], source);
git(["config", "user.email", "fixture@example.invalid"], source);
fs.writeFileSync(path.join(source, "README.md"), "# Ocean Studio\n");
fs.writeFileSync(
  path.join(source, "package.json"),
  JSON.stringify({
    name: "terminal-fixture",
    scripts: {
      check: "node -e \"console.log('CHECK_OK')\"",
      build: "node -e \"console.log('BUILD_OK')\"",
    },
  }),
);
git(["add", "."], source);
git(["commit", "-m", "base"], source);
git(
  ["-c", "init.templateDir=", "clone", "--no-hardlinks", source, memberSource],
  root,
);
const apps = [],
  errors = [];
async function launch(name) {
  const env = { ...process.env, ARKELAB_DATA_DIR: path.join(root, name) };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    ...(process.env.ARKE_PACKAGED_EXE
      ? { executablePath: path.resolve(process.env.ARKE_PACKAGED_EXE) }
      : { args: ["."] }),
    env,
  });
  apps.push(app);
  const page = await app.firstWindow();
  installStateWait(page);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.locator(".app").waitFor();
  return { app, page };
}
const nav = (page, name) =>
  page
    .getByRole("navigation")
    .getByRole("button", {
      name: name === "Terminals" ? /^Terminals/ : name,
      exact: name !== "Terminals",
    });
async function chooseFolder(app, folder) {
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, folder);
}
async function attach(app, page, folder) {
  await chooseFolder(app, folder);
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  const state = await page.evaluate(() => window.arke.call("state")),
    p = state.projects.find((p) => p.path === folder);
  assert.ok(p);
  await page.getByLabel("Active project", { exact: true }).selectOption(p.id);
  return p;
}
async function credentials(page, name, pass, button) {
  await page.getByLabel("Account username", { exact: true }).fill(name);
  await page.getByLabel("Account password", { exact: true }).fill(pass);
  await page.getByRole("button", { name: button, exact: true }).click();
}
async function capture(page, name, width) {
  await page.setViewportSize({ width, height: width === 940 ? 640 : 980 });
  await page.mouse.move(1, 1);
  await page.evaluate(() => document.querySelector(".canvas")?.scrollTo(0, 0));
  await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  if(name.includes('terminal-first-terminal')&&width===940){const box=await page.locator('.terminal-surface').first().boundingBox();assert.ok(box.y<500,'Terminal must be visible in a 940x640 window');}
}
function helper(folder, name, body) {
  const file = path.join(folder, name + ".cjs");
  fs.writeFileSync(
    file,
    `const fs=require('node:fs'),{execFileSync}=require('node:child_process');const call=(action,args={})=>JSON.parse(execFileSync(process.execPath,[process.env.ARKELAB_CLI_PATH,action,JSON.stringify(args)],{encoding:'utf8',env:process.env}));\n${body}\n`,
  );
  return file;
}
async function execute(page, file, marker) {
  await page.waitForFunction(async () =>
    (await window.arke.call("state")).sessions.some(
      (s) => s.status === "running",
    ),
  );
  const session = (
    await page.evaluate(() => window.arke.call("state"))
  ).sessions
    .filter((s) => s.status === "running")
    .at(-1);
  await page.evaluate(
    ({ id, file }) =>
      window.arke.call("terminal:write", { id, data: 'node "' + file + '"\r' }),
    { id: session.id, file },
  );
  await page.waitForFunction(
    async ({ id, marker }) =>
      (await window.arke.call("terminal:buffer", { id })).includes(marker),
    { id: session.id, marker },
    { timeout: 30000 },
  );
}
try {
  const { app: ownerApp, page: owner } = await launch("owner-data");
  assert.ok(
    await owner
      .getByRole("heading", { name: "Terminals", exact: true })
      .count(),
  );
  for (const name of [
    "Agents",
    "Project settings",
    "Development servers",
    "Development areas",
    "Workflow",
    "Product scope",
  ])
    assert.equal(await nav(owner, name).count(), 0);
  await nav(owner, "My account").click();
  await chooseFolder(ownerApp, team);
  await owner.locator('summary').filter({hasText:'Connect to the old local team record'}).click();
  await owner
    .getByRole("button", { name: "Choose the team Git folder", exact: true })
    .click();
  await credentials(
    owner,
    "owner",
    "fixture-owner-passphrase-42",
    "Set up my admin account",
  );
  await owner.waitForFunction(
    async () => (await window.arke.call("state")).identity?.authenticated,
  );
  await nav(owner, "My account").click();
  await credentials(
    owner,
    "ayse",
    "fixture-member-passphrase-42",
    "Create user",
  );
  await owner.getByText("ayse", { exact: true }).waitFor();
  await capture(owner, "terminal-first-accounts-1512.png", 1512);
  const ownerState = await owner.evaluate(() => window.arke.call("state")),
    fingerprint = ownerState.identity.fingerprint;
  await nav(owner, "Terminals").click();
  const p = await attach(ownerApp, owner, source);
  // This legacy Shell fixture uses explicit API setup; native agent startup is
  // covered without a setup button by session-reuse-ui-smoke.mjs.
  await owner.evaluate(projectId=>window.arke.call('agent:bootstrap',{projectId}),p.id);
  for (const file of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"])
    assert.ok(
      fs
        .readFileSync(path.join(source, file), "utf8")
        .includes("arkelab-context.md"),
    );
  assert.ok(
    fs
      .readFileSync(path.join(source, "arkelab-context.md"), "utf8")
      .includes("team.publish"),
  );
  await owner.getByRole("button", { name: "Shell", exact: true }).click();
  const ownerHelper = helper(
    source,
    "owner-agent-fixture",
    `const draft=call('reuse.propose',{name:'Ocean starter',mode:'template',paths:['README.md'],parameters:{companyName:{type:'string',default:'Ocean Studio'}}});const saved=call('reuse.save',{id:draft.proposalId});const exported=call('reuse.export',{bundleId:saved.id,version:saved.version});call('file.write',{path:'generate.cjs',content:exported.script});const workflow=call('workflow.create',{name:'Fixture check',scripts:['check','build'],humanReview:false});call('workflow.next',{id:workflow.id});call('workflow.next',{id:workflow.id});console.log('OWNER_AGENT_FINISHED');`,
  );
  await execute(owner, ownerHelper, "OWNER_AGENT_FINISHED");
  await owner.waitForFunction(async () => {
    const s = await window.arke.call("state");
    return (
      s.filePackages.some((p) => p.name === "Ocean starter") &&
      s.workflows.some((w) => w.status === "completed")
    );
  });
  assert.ok(
    fs
      .readFileSync(path.join(source, "generate.cjs"), "utf8")
      .includes("New project folder"),
  );
  await capture(owner, "terminal-first-terminal-1512.png", 1512);
  await capture(owner, "terminal-first-terminal-940.png", 940);
  await nav(owner, "Templates").click();
  await owner.getByRole("button", { name: /Ocean starter/ }).waitFor();
  const { app: memberApp, page: member } = await launch("member-data");
  await nav(member, "My account").click();
  await chooseFolder(memberApp, team);
  await member.locator('summary').filter({hasText:'Connect to the old local team record'}).click();
  await member
    .getByRole("button", { name: "Choose the team Git folder", exact: true })
    .click();
  await member
    .getByLabel("Admin key fingerprint", { exact: true })
    .fill(fingerprint);
  await member
    .getByRole("button", { name: "Connect to team", exact: true })
    .click();
  await credentials(
    member,
    "ayse",
    "fixture-member-passphrase-42",
    "Sign in",
  );
  await member.locator(".app").waitFor();
  const memberState = await member.evaluate(() => window.arke.call("state"));
  assert.equal(memberState.identity.username, "ayse");
  assert.notEqual(memberState.profile.id, ownerState.profile.id);
  assert.equal(memberState.profiles.length, 1);
  const denied = await member.evaluate(async () => {
    try {
      await window.arke.call("identity:create-user", {
        username: "rogue",
        password: "fixture-rogue-passphrase",
      });
      return false;
    } catch {
      return true;
    }
  });
  assert.equal(denied, true);
  const memberProject=await attach(memberApp, member, memberSource);
  await member.evaluate(projectId=>window.arke.call('agent:bootstrap',{projectId}),memberProject.id);
  await member.getByRole("button", { name: "Shell", exact: true }).click();
  const memberHelper = helper(
    memberSource,
    "member-agent-fixture",
    `const old=call('file.read',{path:'README.md'});call('file.write',{path:'README.md',hash:old.hash,content:['# Ocean Studio','Ayse feature',''].join(String.fromCharCode(10))});const shared=call('team.publish',{projectKey:'arke-fixture',summary:'Ayse sign-in screen',paths:['README.md']});fs.writeFileSync('published-fixture.json',JSON.stringify(shared));console.log('MEMBER_AGENT_FINISHED');`,
  );
  await execute(member, memberHelper, "MEMBER_AGENT_FINISHED");
  const shared = JSON.parse(
    fs.readFileSync(path.join(memberSource, "published-fixture.json")),
  );
  assert.equal(shared.author, "ayse");
  assert.equal(shared.pushed, false);
  await nav(owner, "Knowledge and team").click();
  await owner.getByRole('tab',{name:'Selected file packages'}).click();
  await owner
    .getByRole("button", { name: "Refresh the local list", exact: true })
    .click();
  await owner.getByLabel("Developer", { exact: true }).selectOption("ayse");
  await owner
    .getByRole("button", { name: "Compare with my own project", exact: true })
    .click();
  await owner.getByText("Show diff", { exact: true }).click();
  await capture(owner, "terminal-first-team-940.png", 940);
  await capture(owner, "terminal-first-team-1512.png", 1512);
  assert.equal(
    fs.readFileSync(path.join(source, "README.md"), "utf8"),
    "# Ocean Studio\n",
  );
  await nav(owner, "Terminals").click();
  const applyHelper = helper(
    source,
    "apply-agent-fixture",
    `const preview=call('team.preview',{id:${JSON.stringify(shared.id)}});if(preview.author!=='ayse')throw Error('wrong author');const plan=call('team.plan',{id:preview.id,projectKey:'arke-fixture',paths:['README.md']});call('package.apply',{id:plan.id,hash:plan.hash});console.log('TEAM_APPLY_FINISHED');`,
  );
  await execute(owner, applyHelper, "TEAM_APPLY_FINISHED");
  assert.equal(
    fs.readFileSync(path.join(source, "README.md"), "utf8"),
    "# Ocean Studio\nAyse feature\n",
  );
  await owner.evaluate(async (projectId) => {
    await window.arke.call("usage:record", {
      projectId,
      source: "fixture-meter",
      eventId: "usd-fixture",
      provider: "codex",
      model: "gpt-5.3-codex",
      quality: "measured",
      input: 1000000,
      output: 100000,
      cachedInput: 500000,
      cacheWriteInput: 0,
    });
    await window.arke.call("usage:record", {
      projectId,
      source: "fixture-unknown",
      eventId: "unknown-fixture",
      provider: "gemini",
      quality: "unknown",
    });
  }, p.id);
  await owner.reload();
  await owner.locator(".app").waitFor();
  await owner.getByLabel("Active project", { exact: true }).selectOption(p.id);
  // Spending is no menu item of its own: it is folded under the terminal's Activity.
  assert.equal(await nav(owner, "Spending").count(), 0);
  await nav(owner, "Terminals").click();
  await owner.getByRole("tab", { name: "Activity" }).click();
  await owner.locator("details.terminal-usage > summary").click();
  await owner
    .locator(".usage-report")
    .getByRole("heading", { name: "Spending", exact: true })
    .waitFor();
  assert.ok((await owner.locator(".spend-total").innerText()).includes("2,36"));
  await capture(owner, "terminal-first-spend-1512.png", 1512);
  await capture(owner, "terminal-first-spend-940.png", 940);
  const memberSessions = (
    await member.evaluate(() => window.arke.call("state"))
  ).sessions;
  for (const session of memberSessions.filter((s) => s.status === "running"))
    await member.evaluate(
      (id) => window.arke.call("terminal:stop", { id }),
      session.id,
    );
  await member.waitForFunction(async () =>
    (await window.arke.call("state")).sessions.every(
      (s) => s.status !== "running",
    ),
  );
  await nav(member, "My account").click();
  await member.getByRole("button", { name: "Sign out", exact: true }).click();
  await member
    .getByRole("heading", { name: "Sign in to ArkeLab", exact: true })
    .waitFor();
  assert.equal(
    (await member.evaluate(() => window.arke.call("state"))).projects.length,
    0,
  );
  assert.equal(
    await member.evaluate(async () => {
      try {
        await window.arke.call("file:read", {
          projectId: "any",
          path: "README.md",
        });
        return false;
      } catch {
        return true;
      }
    }),
    true,
  );
  await capture(member, "terminal-first-login-940.png", 940);
  assert.deepEqual(errors, []);
  console.log(
    "Terminal first UI PASS: real PTY CLI creates reusable generator and executes checks; administrator-only offline accounts; separate member profile; signed selective team apply; USD reference and unknown usage; locked IPC; 1512/940 captures. No model calls or remote Git pushes.",
  );
} catch (error) {
  console.error(error.stack);
  for (let i = 0; i < apps.length; i++) {
    const page = await apps[i].firstWindow().catch(() => null);
    await page
      ?.screenshot({
        path: path.join(artifacts, "terminal-first-error-" + i + ".png"),
        fullPage: true,
      })
      .catch(() => {});
  }
  throw error;
} finally {
  for (const app of apps.reverse()) await app.close().catch(() => {});
}
