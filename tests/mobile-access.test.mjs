import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { parsePairing, pair, request, sessionLabel } from "../apps/mobile/protocol.js";

const require = createRequire(import.meta.url);
const { MobileAccess } = require("../electron/mobile-access.cjs");
const { MobileGateway } = require("../electron/mobile-gateway.cjs");
const { MobileTransport } = require("../electron/mobile-transport.cjs");
const { Tailnet, tailnetBinary, tailnetHostname } = require("../electron/tailnet.cjs");
const { MobileDesktop, inputEvent } = require("../electron/mobile-desktop.cjs");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");

function fixture() {
  return {
    services: { data: { projects: [{ id: "p1", name: "ArkeLab", path: "/secret/path" }], agentSessions: [], approvals: [] }, saves: 0, save() { this.saves++; } },
    mobile: new MobileAccess(),
  };
}
function enroll(services, mobile, capabilities = ["read", "start", "interact", "stop", "respond"]) {
  const pairing = mobile.createPairing(services, "default", { name: "Phone", capabilities });
  return mobile.completePairing(services, "default", pairing.pairingId, pairing.pairingSecret);
}

test("a mobile device is paired to exactly one profile and profile state never stores its token", () => {
  const { services, mobile } = fixture();
  const pairing = mobile.createPairing(services, "profile-a", {
    name: "Alex's iPhone",
    capabilities: ["read", "start", "stop"],
  });
  const enrolled = mobile.completePairing(services, "profile-a", pairing.pairingId, pairing.pairingSecret);
  assert.equal(enrolled.device.name, "Alex's iPhone");
  assert.deepEqual(enrolled.device.capabilities, ["read", "start", "stop"]);
  assert.equal(JSON.stringify(services.data).includes(enrolled.token), false);
  assert.equal(mobile.authenticate(services, enrolled.device.id, enrolled.token, "start").id, enrolled.device.id);
  assert.throws(() => mobile.authenticate(services, enrolled.device.id, enrolled.token, "respond"), /[Nn]o (mobile device |operation )?permission/);
  assert.throws(() => mobile.completePairing(services, "profile-b", pairing.pairingId, pairing.pairingSecret), /not found/);
});

test("a pairing code works once and a wrong secret is refused", () => {
  const { services, mobile } = fixture();
  const pairing = mobile.createPairing(services, "default", { name: "Phone", capabilities: ["read"] });
  assert.throws(() => mobile.completePairing(services, "default", pairing.pairingId, "x".repeat(43)), /verification failed/);
  mobile.completePairing(services, "default", pairing.pairingId, pairing.pairingSecret);
  assert.throws(() => mobile.completePairing(services, "default", pairing.pairingId, pairing.pairingSecret), /not found/);
});

test("revocation is durable and invalidates the mobile token", () => {
  const { services, mobile } = fixture();
  const enrolled = enroll(services, mobile, ["read"]);
  mobile.revoke(services, enrolled.device.id);
  assert.deepEqual(mobile.list(services), []);
  assert.throws(() => mobile.authenticate(services, enrolled.device.id, enrolled.token, "read"), /[Nn]o (mobile device |operation )?permission/);
});

test("polling does not rewrite profile state on every request", () => {
  const { services, mobile } = fixture();
  const enrolled = enroll(services, mobile);
  const before = services.saves;
  for (let i = 0; i < 5; i++) mobile.authenticate(services, enrolled.device.id, enrolled.token, "read");
  assert.equal(services.saves, before + 1);
});

test("hidden projects cannot reach the phone and GitHub access is a separate device permission", async () => {
  const { services, mobile } = fixture();
  services.data.projects.push({ id: "hidden", name: "Hidden repo", mobileAccess: false });
  const { device, token } = enroll(services, mobile);
  const credentials = { deviceId: device.id, token };
  const gateway = new MobileGateway(mobile, {
    live: async () => [{ projectId: "p1", id: "visible" }, { projectId: "hidden", id: "secret" }],
    chats: async () => [{ projectId: "p1" }, { projectId: "hidden" }],
    github: async () => ({ connected: true }),
    jira: async (_profile, args) => ({ projectId: args.projectId }),
    write: async (_profile, args) => ({ id: args.id, sent: true }),
    activity: async ids => [...ids],
  });
  const status = await gateway.request(services, "default", credentials, "status.read");
  assert.equal(status.githubAllowed, false);
  assert.deepEqual(status.projects.map(project => project.id), ["p1"]);
  assert.deepEqual(status.sessions.map(session => session.id), ["visible"]);
  assert.deepEqual(status.chats.map(chat => chat.projectId), ["p1"]);
  await assert.rejects(gateway.request(services, "default", credentials, "project.read", { projectId: "hidden" }), /not found/);
  await assert.rejects(gateway.request(services, "default", credentials, "jira.read", { projectId: "hidden" }), /not found/);
  await assert.rejects(gateway.request(services, "default", credentials, "jira.read", { projectId: "unknown" }), /not found/);
  assert.deepEqual(await gateway.request(services, "default", credentials, "jira.read", { projectId: "p1" }), { projectId: "p1" });
  assert.deepEqual(await gateway.request(services, "default", credentials, "session.write", { id: "visible" }), { id: "visible", sent: true });
  assert.deepEqual(await gateway.request(services, "default", credentials, "activity.read"), ["p1"]);
  await assert.rejects(gateway.request(services, "default", credentials, "github.manage", { action: "status" }), /GitHub management permission/);
  assert.throws(() => mobile.createPairing(services, "default", { name: "New phone", capabilities: ["read", "github"] }), /after pairing/);
  mobile.setOptional(services, device.id, "github", true);
  assert.deepEqual(await gateway.request(services, "default", credentials, "github.manage", { action: "status" }), { connected: true });
  mobile.setOptional(services, device.id, "github", false);
  await assert.rejects(gateway.request(services, "default", credentials, "github.manage", { action: "status" }), /GitHub management permission/);
});

test("the gateway reports live terminals, shells with the CLI inside them, without paths, and only explains errors to authenticated devices", async () => {
  const { services, mobile } = fixture();
  const enrolled = enroll(services, mobile);
  services.data.agentSessions.push({ id: "g1", projectId: "p1", status: "waiting-approval" });
  services.data.approvals.push({ id: "a1", sessionId: "g1", hash: "h", status: "pending", createdAt: "t", payload: { method: "item/commandExecution/requestApproval", params: { command: ["npm", "test"] } } });
  const live = [{ id: "s1", provider: "claude", projectId: "p1", startedAt: "t" }, { id: "s2", provider: "shell", cli: "codex", projectId: "p1" }];
  const gateway = new MobileGateway(mobile, { live: async () => live, start: async () => { throw Error("Concurrent agent limit (3)"); } });
  const credentials = { deviceId: enrolled.device.id, token: enrolled.token };
  const state = await gateway.request(services, "default", credentials, "status.read");
  assert.deepEqual(state.sessions.map((s) => [s.id, s.provider, s.cli]), [["s1", "claude", null], ["s2", "shell", "codex"]]);
  assert.equal(JSON.stringify(state).includes("/secret/path"), false);
  assert.deepEqual(state.approvals[0], { id: "a1", agentId: "g1", hash: "h", type: "item/commandExecution/requestApproval", summary: "npm test", answerable: true, createdAt: "t" });
  await assert.rejects(gateway.request(services, "default", credentials, "agent.start", { projectId: "p1" }), (error) => error.mobileVisible && /limit/.test(error.message));
  await assert.rejects(gateway.request(services, "default", { deviceId: enrolled.device.id, token: "y".repeat(43) }, "status.read"), (error) => !error.mobileVisible);
  await assert.rejects(gateway.request(services, "default", credentials, "shell.exec"), /not supported/);
});

async function serve(transport) {
  const server = http.createServer((req, res) => transport.handle(req, res));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((resolve) => server.close(resolve)) };
}

test("the HTTP endpoint accepts only JSON POSTs without a browser origin and hides why a request was refused", async () => {
  const visible = Object.assign(Error("Live agent terminal not found"), { mobileVisible: true });
  const transport = new MobileTransport({
    request: async (payload) => {
      if (payload.action === "status.read") return { ok: true };
      if (payload.action === "agent.stop") throw visible;
      throw Error("No mobile device permission");
    },
    pair: async () => { throw Error("Pairing request not found"); },
  });
  const { base, close } = await serve(transport);
  try {
    const post = (path, body, headers = {}) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    assert.equal((await fetch(base + "/v1/request")).status, 404);
    assert.equal((await post("/v1/other", {})).status, 404);
    assert.equal((await post("/v1/request", {}, { Origin: "https://evil.example" })).status, 404);
    const ok = await post("/v1/request", { action: "status.read" });
    assert.deepEqual(await ok.json(), { result: { ok: true } });
    const denied = await post("/v1/request", { action: "agent.start" });
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { error: "Mobile request rejected" });
    const explained = await post("/v1/request", { action: "agent.stop" });
    assert.equal(explained.status, 400);
    assert.match((await explained.json()).error, /terminal not found/);
    assert.equal((await post("/v1/pair", {})).status, 403);
    const broken = await fetch(base + "/v1/request", { method: "POST", body: "{" });
    assert.equal(broken.status, 403);
  } finally {
    await close();
  }
});

test("the endpoint listens on loopback only and is offered to phones once the tailnet gives it a name", async () => {
  const transport = new MobileTransport({ request: async () => ({}), pair: async () => ({}) });
  try {
    const port = await transport.listen();
    assert.equal(await transport.listen(), port, "a second start keeps the same listener");
    assert.equal(transport.server.address().address, "127.0.0.1");
    assert.deepEqual(transport.status(), { running: false, endpoint: null });
    transport.publish("http://arkelab-mac.tail1234.ts.net/v1");
    assert.deepEqual(transport.status(), { running: true, endpoint: "http://arkelab-mac.tail1234.ts.net/v1" });
  } finally {
    await transport.stop();
  }
  assert.deepEqual(transport.status(), { running: false, endpoint: null });
});

function fakeNode() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.stdin = new PassThrough();
  child.written = "";
  child.stdin.on("data", (part) => { child.written += part; });
  child.kill = () => {};
  return child;
}

test("ArkeLab's tailnet node reports its login link and then the MagicDNS endpoint", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arkelab-tailnet-"));
  const binary = path.join(dir, "arkelab-net");
  fs.writeFileSync(binary, "");
  let child, args;
  const net = new Tailnet({ binary, dir: path.join(dir, "state"), hostname: "arkelab-test", spawnImpl: (file, list) => { args = list; return (child = fakeNode()); } });
  let changes = 0;
  net.onChange = () => changes++;
  assert.equal(net.endpoint(), null);
  net.start("127.0.0.1:4100");
  assert.deepEqual(args, ["-dir", path.join(dir, "state"), "-hostname", "arkelab-test", "-target", "127.0.0.1:4100"]);
  assert.equal(net.start("127.0.0.1:4100").state, "Starting", "the same target does not restart the node");
  const waiting = net.settle(2000);
  child.stdout.write('{"state":"NeedsLogin"}\n{"state":"NeedsLogin","authURL":"https://login.tailscale.com/a/abc"}\nnot json\n');
  assert.deepEqual(await waiting, { available: true, blocked: null, state: "NeedsLogin", authURL: "https://login.tailscale.com/a/abc", dnsName: null, error: null });
  child.stdout.write('{"state":"Running","dnsName":"arkelab-test.tail1234.ts.net","ip":"100.64.0.9"}\n');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(net.endpoint(), "http://arkelab-test.tail1234.ts.net/v1");
  assert.ok(changes >= 3);
  net.logout();
  assert.equal(child.written, "logout\n");
  net.stop();
  assert.equal(child.stdin.writableEnded, true, "stopping closes the node's input so it leaves cleanly");
  assert.equal(net.status().state, "Stopped");
  assert.equal(new Tailnet({ binary: path.join(dir, "missing"), dir }).available(), false);
  // A build that found a known vulnerability leaves the node out and says which.
  const held = path.join(dir, "held");
  fs.mkdirSync(held);
  fs.writeFileSync(path.join(held, "blocked.txt"), "GO-2026-0001\n");
  assert.equal(new Tailnet({ binary: path.join(held, "arkelab-net"), dir }).status().blocked, "GO-2026-0001");
  assert.equal(new Tailnet({ binary: path.join(dir, "missing"), dir }).status().blocked, null);
  assert.throws(() => new Tailnet({ binary: path.join(dir, "missing"), dir }).start("127.0.0.1:1"), /network component/);
  assert.equal(tailnetHostname("Ayaz's MacBook-Pro.local"), "arkelab-ayaz-s-macbook-pro");
  assert.equal(tailnetHostname("???"), "arkelab-desktop");
  assert.equal(tailnetBinary({ packaged: true, resourcesPath: "/R", platform: "win32" }), path.join("/R", "arke-tools", "tailnet", "arkelab-net.exe"));
  assert.equal(tailnetBinary({ packaged: false, appPath: "/A", platform: "darwin", arch: "arm64" }), path.join("/A", "build", "tailnet", "mac-arm64", "arkelab-net"));
});

test("a phone's node is signed in on the desktop and handed over as its state; an unused one is signed out", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arkelab-enroll-"));
  const binary = path.join(dir, "arkelab-net");
  fs.writeFileSync(binary, "");
  const spawned = [];
  const net = new Tailnet({ binary, dir, spawnImpl: (file, list) => { const child = fakeNode(); spawned.push({ list, child }); return child; } });
  const links = [], phone = path.join(dir, "phone");
  const enrolled = net.enroll({ dir: phone, hostname: "arkelab-phone-1", onLink: (link) => links.push(link) });
  assert.deepEqual(spawned[0].list, ["-dir", phone, "-hostname", "arkelab-phone-1", "-enroll"]);
  spawned[0].child.stdout.write('{"state":"NeedsLogin","authURL":"https://login.tailscale.com/a/x"}\n{"state":"NeedsLogin","authURL":"https://login.tailscale.com/a/x"}\n');
  spawned[0].child.stdout.write('{"state":"Enrolled","identity":"c3RhdGU="}\n');
  spawned[0].child.emit("exit", 0);
  assert.equal(await enrolled, "c3RhdGU=");
  assert.deepEqual(links, ["https://login.tailscale.com/a/x"], "the approval page is opened once");
  const failed = net.enroll({ dir: phone, hostname: "arkelab-phone-2" });
  spawned[1].child.emit("exit", 1);
  await assert.rejects(failed, /half-done/);
  const cancelled = net.enroll({ dir: phone, hostname: "arkelab-phone-3", timeout: 20 });
  await assert.rejects(cancelled, /5 minutes/);
  assert.equal(spawned[2].child.stdin.writableEnded, true);
  fs.writeFileSync(path.join(phone, "tailscaled.state"), "{}");
  net.forget(phone);
  assert.deepEqual(spawned[3].list, ["-dir", phone, "-logout"]);
  spawned[3].child.emit("exit", 0);
  assert.equal(fs.existsSync(phone), false, "the unused node's state is removed after it signs out");
});

test("Funnel publishes the endpoint over HTTPS while it runs, asks once for its approval, and stops with it", async () => {
  const { Funnel, FUNNEL_PORT } = require("../electron/tailscale.cjs");
  let child, args;
  const funnel = new Funnel({ spawnImpl: (file, list) => { args = [file, ...list]; return (child = fakeNode()); } });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  funnel.start("/usr/local/bin/tailscale", 51200);
  assert.deepEqual(args, ["/usr/local/bin/tailscale", "funnel", "--https=" + FUNNEL_PORT, "http://127.0.0.1:51200"]);
  assert.equal(funnel.state.state, "Starting");
  child.stdout.write("Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/funnel?node=abc\n");
  await tick();
  assert.deepEqual([funnel.state.state, funnel.state.authURL, funnel.endpoint()], ["NeedsFunnel", "https://login.tailscale.com/f/funnel?node=abc", null]);
  child.stdout.write("Available on the internet:\n\nhttps://work-mac.tail1234.ts.net:8443/\n|-- proxy http://127.0.0.1:51200\n");
  await tick();
  assert.equal(funnel.endpoint(), "https://work-mac.tail1234.ts.net:8443/v1");
  let killed = false;
  child.kill = () => { killed = true; };
  funnel.stop();
  assert.equal(killed, true, "stopping ArkeLab's mobile access takes the address off the internet");
  assert.equal(funnel.endpoint(), null);
});

test("with a saved Tailscale OAuth client, each phone gets a one-time pre-approved key and no browser opens", async () => {
  const { TailscaleKeys } = require("../electron/tailscale-keys.cjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arkelab-keys-"));
  const file = path.join(dir, "tailscale-oauth.json");
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: (t) => Buffer.from("enc:" + t), decryptString: (b) => b.toString().slice(4) };
  const calls = [];
  let accept = true;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/oauth/token")) return { ok: accept, status: accept ? 200 : 401, json: async () => (accept ? { access_token: "tok" } : { message: "invalid client" }) };
    return { ok: true, status: 200, json: async () => ({ key: "tskey-auth-one" }) };
  };
  const keys = new TailscaleKeys({ file, safeStorage, fetchImpl });
  assert.deepEqual(keys.status(), { configured: false });
  await assert.rejects(keys.phoneKey(), /not set/);
  await assert.rejects(keys.save({ clientId: "c", secret: "s", tag: "arkelab" }), /tag:/);
  accept = false;
  await assert.rejects(keys.save({ clientId: "c", secret: "s" }), /not accepted \(invalid client\)/);
  assert.equal(fs.existsSync(file), false, "a rejected client is not kept");
  accept = true;
  assert.deepEqual(await keys.save({ clientId: "c", secret: "s" }), { configured: true, clientId: "c", tag: "tag:arkelab-phone" });
  assert.equal(fs.readFileSync(file, "utf8").includes('"s"'), false, "the secret is stored encrypted");
  assert.equal(await keys.phoneKey(), "tskey-auth-one");
  const request = JSON.parse(calls.at(-1).init.body);
  assert.equal(calls.at(-1).init.headers.Authorization, "Bearer tok");
  assert.deepEqual(request.capabilities.devices.create, { reusable: false, ephemeral: false, preauthorized: true, tags: ["tag:arkelab-phone"] });
  assert.equal(request.expirySeconds, 600);
  assert.deepEqual(keys.clear(), { configured: false });
});

test("the phone's screen control accepts only known events and maps them onto the main screen", async () => {
  assert.throws(() => inputEvent({ type: "click", x: 1.5, y: 0 }), /position/);
  assert.throws(() => inputEvent({ type: "key", key: "f12" }), /not supported/);
  assert.throws(() => inputEvent({ type: "key", key: "c", modifiers: ["hyper"] }), /not supported/);
  assert.throws(() => inputEvent({ type: "text", text: "x".repeat(501) }), /500/);
  assert.throws(() => inputEvent({ type: "exec" }), /not supported/);
  assert.deepEqual(inputEvent({ type: "scroll", dx: 900, dy: -3.4, x: 0.5, y: 0.5 }), { type: "scroll", dx: 50, dy: -3, x: 0.5, y: 0.5 });
  const calls = [], active = [];
  const input = { getScreenSize: () => ({ width: 1801, height: 1001 }), moveMouse: (...a) => calls.push(["move", ...a]), mouseClick: (...a) => calls.push(["click", ...a]), mouseToggle: (...a) => calls.push(["toggle", ...a]), scrollMouse: (...a) => calls.push(["scroll", ...a]), keyTap: (...a) => calls.push(["key", ...a]), typeString: (t) => calls.push(["text", t]) };
  const image = (bytes) => ({ isEmpty: () => false, toJPEG: () => Buffer.from(bytes), getSize: () => ({ width: 1280, height: 711 }) });
  let screenshot = image("one");
  const desktop = new MobileDesktop({ capture: async () => screenshot, input: () => input, permissions: () => ({ screen: "granted", input: true }), onActive: (d) => active.push(d?.name || null), platform: "win32" });
  const phone = { id: "d1", name: "iPhone", capabilities: ["screen"] };
  await desktop.send(phone, { type: "click", x: 0.5, y: 1, button: "right" });
  await desktop.send(phone, { type: "key", key: "c", modifiers: ["command"] });
  await desktop.send(phone, { type: "down", x: 0, y: 0 });
  assert.deepEqual(calls, [["move", 900, 1000], ["click", "right", false], ["key", "c", ["control"]], ["move", 0, 0], ["toggle", "down", "left"]]);
  const first = await desktop.frame(phone, { width: 1280 });
  assert.equal(Buffer.from(first.image, "base64").toString(), "one");
  assert.deepEqual(await desktop.frame(phone, { since: first.hash }), { hash: first.hash, unchanged: true, width: 1280, height: 711 });
  screenshot = image("two");
  assert.ok((await desktop.frame(phone, { since: first.hash })).image);
  desktop.end();
  assert.deepEqual(calls.at(-1), ["toggle", "up", "left"], "a held mouse button is released when the session ends");
  assert.deepEqual(active, ["iPhone", null]);
  // Screen Recording is a macOS permission: pin the platform so the result does not depend on the host OS.
  const locked = new MobileDesktop({ capture: async () => screenshot, input: () => input, permissions: () => ({ screen: "denied", input: false }), platform: "darwin" });
  await assert.rejects(locked.frame(phone), /Screen Recording/);
  await assert.rejects(locked.send(phone, { type: "text", text: "a" }), /Accessibility/);
  const lockedWin = new MobileDesktop({ capture: async () => screenshot, input: () => input, permissions: () => ({ screen: "denied", input: false }), platform: "win32" });
  assert.ok((await lockedWin.frame(phone)).image, "only macOS gates capture on Screen Recording");
  await assert.rejects(lockedWin.send(phone, { type: "text", text: "a" }), /Accessibility/);
});

test("screen access is a separate per-phone permission; without it the phone is told why instead of being unpaired", async () => {
  const { services, mobile } = fixture();
  const { device, token } = enroll(services, mobile);
  const seen = [];
  const gateway = new MobileGateway(mobile, { screenFrame: async (d, args) => { seen.push([d.id, args.width]); return { hash: "h" }; } });
  await assert.rejects(gateway.request(services, "default", { deviceId: device.id, token }, "screen.frame", { width: 800 }), (error) => error.mobileVisible && /screen permission is off/.test(error.message));
  assert.deepEqual(mobile.setScreen(services, device.id, true)[0].capabilities, ["interact", "read", "respond", "screen", "start", "stop"]);
  assert.deepEqual(await gateway.request(services, "default", { deviceId: device.id, token }, "screen.frame", { width: 800 }), { hash: "h" });
  assert.deepEqual(seen, [[device.id, 800]]);
  mobile.setScreen(services, device.id, false);
  await assert.rejects(gateway.request(services, "default", { deviceId: device.id, token }, "screen.input", {}), /screen permission is off/);
  assert.throws(() => mobile.createPairing(services, "default", { name: "x", capabilities: ["root"] }), /permissions/);
});

test("the phone can make a new project and read the desktop's AI activity, each behind its own permission", async () => {
  const { services, mobile } = fixture();
  const { device, token } = enroll(services, mobile);
  const made = [];
  const gateway = new MobileGateway(mobile, {
    createProject: async (profileId, args) => { made.push([profileId, args.name]); return { projectId: "p2", name: args.name }; },
    activity: async () => ({ tools: [{ id: "claude", today: 10, week: 20, turns: 2, limits: [] }], running: [], recent: [] }),
  });
  const as = (action, args) => gateway.request(services, "default", { deviceId: device.id, token }, action, args);
  assert.deepEqual(await as("project.create", { name: "New job" }), { projectId: "p2", name: "New job" });
  assert.deepEqual(made, [["default", "New job"]]);
  assert.equal((await as("activity.read")).tools[0].week, 20);
  // A phone paired with read only cannot make projects.
  const reader = mobile.createPairing(services, "default", { name: "reads", capabilities: ["read"] });
  const paired = mobile.completePairing(services, "default", reader.pairingId, reader.pairingSecret, "reads");
  await assert.rejects(gateway.request(services, "default", { deviceId: paired.device.id, token: paired.token }, "project.create", { name: "x" }));
});

test("an agent's new reply is announced once, never the person's own message or a reply still being written", async () => {
  const { newReplies } = await import("../apps/mobile/protocol.js");
  const chats = [{ projectId: "a", at: "2026-10-26T10:00:00Z", preview: "Ready", working: false }, { projectId: "b", at: "2026-10-26T10:00:00Z", preview: "Sen: yap", working: false }];
  const first = newReplies(chats, {});
  assert.deepEqual(first.replies, [], "projects seen for the first time are only remembered");
  const later = [{ ...chats[0], at: "2026-10-26T10:05:00Z", preview: "Tests passed" }, { ...chats[1], at: "2026-10-26T10:05:00Z", preview: "You: continue" }];
  const second = newReplies(later, first.next);
  assert.deepEqual(second.replies.map((chat) => chat.preview), ["Tests passed"]);
  assert.deepEqual(newReplies(later, second.next).replies, [], "the same reply is not announced twice");
  const writing = newReplies([{ ...later[0], at: "2026-10-26T10:09:00Z", working: true }], second.next);
  assert.deepEqual([writing.replies, writing.next.a], [[], "2026-10-26T10:05:00Z"], "a reply still being written waits");
});

test("the phone accepts only fresh pairing codes that point at a Tailscale address", () => {
  const base = { endpoint: "http://100.88.1.2:51234/v1", profileId: "default", pairingId: "id", pairingSecret: "s".repeat(43) };
  assert.equal(parsePairing(JSON.stringify(base)).pairingId, "id");
  assert.equal(parsePairing(JSON.stringify({ ...base, endpoint: "http://[fd7a:115c:a1e0::5]:80/v1" })).profileId, "default");
  assert.equal(parsePairing(JSON.stringify({ ...base, endpoint: "http://work-mac.tail1234.ts.net:51234/v1" })).profileId, "default");
  assert.equal(parsePairing(JSON.stringify({ ...base, endpoint: "http://arkelab-mac.tail1234.ts.net/v1" })).profileId, "default");
  assert.throws(() => parsePairing(JSON.stringify({ ...base, endpoint: "http://ts.net.evil.example:80/v1" })), /Tailscale/);
  // A desktop published with Tailscale Funnel is reached over HTTPS at its ts.net name, and only there.
  assert.equal(parsePairing(JSON.stringify({ ...base, endpoint: "https://work-mac.tail1234.ts.net:8443/v1" })).profileId, "default");
  assert.throws(() => parsePairing(JSON.stringify({ ...base, endpoint: "https://evil.example:8443/v1" })), /Tailscale/);
  assert.throws(() => parsePairing(JSON.stringify({ ...base, endpoint: "https://100.64.0.9:8443/v1" })), /Tailscale/);
  assert.throws(() => parsePairing("not json"), /[Cc]ould not read/);
  assert.equal(sessionLabel({ provider: "shell", cli: "claude" }), "claude · terminal");
  assert.equal(sessionLabel({ provider: "shell", cli: null }), "terminal");
  assert.equal(sessionLabel({ provider: "codex" }), "codex");
  assert.throws(() => parsePairing(JSON.stringify({ ...base, pairingSecret: "" })), /incomplete/);
  assert.throws(() => parsePairing(JSON.stringify({ ...base, endpoint: "http://192.168.1.4:80/v1" })), /Tailscale/);
  assert.throws(() => parsePairing(JSON.stringify({ ...base, endpoint: "https://evil.example/v1" })), /Tailscale/);
  assert.throws(() => parsePairing(JSON.stringify({ ...base, expiresAt: "2000-01-01T00:00:00Z" })), /expired/);
});

test("the phone pairs and talks to a real desktop endpoint, and a revoked phone is told to pair again", async () => {
  const { services, mobile } = fixture();
  const gateway = new MobileGateway(mobile, { live: () => [] });
  const transport = new MobileTransport({
    request: ({ profileId, deviceId, token, action, args }) => gateway.request(services, profileId, { deviceId, token }, action, args),
    pair: ({ profileId, pairingId, pairingSecret, deviceName }) => mobile.completePairing(services, profileId, pairingId, pairingSecret, deviceName),
  });
  const { base, close } = await serve(transport);
  try {
    const code = mobile.createPairing(services, "default", { name: "iPhone", capabilities: ["read"] });
    const connection = await pair({ ...code, endpoint: base + "/v1" });
    assert.equal(connection.device.name, "iPhone");
    const state = await request(connection, "status.read");
    assert.deepEqual(state.projects, [{ id: "p1", name: "ArkeLab" }]);
    await assert.rejects(request(connection, "agent.start", { projectId: "p1", provider: "codex" }), (error) => error.revoked);
    mobile.revoke(services, connection.device.id);
    await assert.rejects(request(connection, "status.read"), (error) => error.revoked && error.status === 403);
  } finally {
    await close();
  }
  await assert.rejects(request({ endpoint: base + "/v1", profileId: "default", device: { id: "x" }, token: "t" }, "status.read"), (error) => error.status === 0 && /Cannot reach/.test(error.message));
});

test("the phone sees a full-screen CLI as its drawn screen, and may navigate CLI menus with the supported keys", async () => {
  const { MobileScreen, MOBILE_KEYS } = require("../electron/mobile-screen.cjs");
  // Earlier output, a resize, then a TUI clearing the screen and drawing its prompt with cursor moves.
  const screen = new MobileScreen([{ data: "$ claude\r\n", cols: 40, rows: 6 }, { data: "\x1b[2J\x1b[H\x1b[1m> \x1b[0mfix tests\x1b[3;1H  1. Yes\r\n  2. No", cols: 30, rows: 6 }]);
  screen.feed("\x1b[3;1H\x1b[32m❯ 1. Yes\x1b[0m", 30, 6);
  const lines = await screen.lines();
  assert.deepEqual(lines.slice(-4, -2), ["> fix tests", ""]);
  assert.deepEqual(lines.slice(-2), ["❯ 1. Yes", "  2. No"]);
  assert.ok(!lines.some((line) => line.includes("\x1b")));
  screen.dispose();
  assert.deepEqual(Object.keys(MOBILE_KEYS).sort(), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "ctrl-c", "down", "enter", "escape", "up"]);
  assert.equal(MOBILE_KEYS.enter, "\r");
  assert.equal(MOBILE_KEYS.up, "\x1b[A");
  const { services, mobile } = fixture();
  const { device, token } = enroll(services, mobile);
  const credentials = { deviceId: device.id, token };
  const gateway = new MobileGateway(mobile, { read: async (_, args) => ({ id: args.id, lines: [] }), key: async () => ({ sent: true }) });
  assert.deepEqual(await gateway.request(services, "default", credentials, "session.read", { id: "t" }), { id: "t", lines: [] });
  assert.deepEqual(await gateway.request(services, "default", credentials, "session.key", { id: "t", key: "1" }), { sent: true });
});

test("a project's agent conversation reads as chat: messages and one line per step, never tool output", async () => {
  const os = require("node:os"), path = require("node:path");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "arke-chat-"));
  const saved = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME };
  process.env.CLAUDE_CONFIG_DIR = path.join(home, "claude");
  process.env.CODEX_HOME = path.join(home, "codex");
  try {
    const { transcripts, readTranscript, screenMenu, claudeFolder } = require("../electron/mobile-chat.cjs");
    const cwd = "/work/my.app";
    const jsonl = (rows) => rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    fs.mkdirSync(claudeFolder(cwd), { recursive: true });
    assert.equal(path.basename(claudeFolder(cwd)), "-work-my-app");
    fs.writeFileSync(path.join(claudeFolder(cwd), "a.jsonl"), jsonl([
      { type: "user", uuid: "1", timestamp: "2026-10-25T10:00:00Z", message: { role: "user", content: "<command-name>/clear</command-name>" } },
      { type: "user", uuid: "2", timestamp: "2026-10-25T10:00:01Z", message: { role: "user", content: "Fix the tests" } },
      { type: "assistant", uuid: "3", message: { content: [{ type: "thinking", thinking: "secret plan" }, { type: "text", text: "Looking into it." }] } },
      { type: "assistant", uuid: "4", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "npm test", description: "Run the tests" } }] } },
      { type: "user", uuid: "5", message: { content: [{ type: "tool_result", content: "TOKEN=abc failing output" }] } },
      { type: "assistant", uuid: "6", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "/work/my.app/src/a.js" } }] } },
      { type: "assistant", uuid: "7", isSidechain: true, message: { content: [{ type: "text", text: "subagent chatter" }] } },
      { type: "assistant", uuid: "8", message: { content: [{ type: "text", text: "Done, tests are green." }] } },
      { type: "ai-title", aiTitle: "Test fix" },
    ]));
    const day = new Date(), dir = path.join(process.env.CODEX_HOME, "sessions", String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "rollout-x.jsonl"), jsonl([
      { type: "session_meta", payload: { cwd, id: "c1" } },
      { type: "event_msg", payload: { type: "item_completed", item: { type: "UserMessage", content: [{ type: "text", text: "Bump the version" }] } } },
      { type: "event_msg", payload: { type: "item_completed", item: { type: "Reasoning", summary_text: ["hidden"] } } },
      { type: "event_msg", payload: { type: "item_completed", item: { type: "CommandExecution", command: ["/bin/zsh", "-lc", "npm version patch"], parsed_cmd: [{ type: "unknown", cmd: "npm version patch" }], aggregated_output: "v1.0.1" } } },
      { type: "event_msg", payload: { type: "item_completed", item: { type: "FileChange", changes: { "/work/my.app/package.json": { unified_diff: "-1\n+2" } } } } },
      { type: "event_msg", payload: { type: "item_completed", item: { type: "AgentMessage", phase: "final_answer", content: [{ type: "text", text: "**1.0.1** is ready." }] } } },
    ]));
    fs.writeFileSync(path.join(dir, "rollout-other.jsonl"), jsonl([{ type: "session_meta", payload: { cwd: "/elsewhere" } }]));
    const found = transcripts([cwd]);
    assert.deepEqual(found.map((entry) => entry.tool).sort(), ["claude", "codex"]);
    const claude = readTranscript(found.find((entry) => entry.tool === "claude"));
    assert.equal(claude.title, "Test fix");
    assert.deepEqual(claude.messages.map(({ role, text }) => [role, text]), [["user", "Fix the tests"], ["agent", "Looking into it."], ["step", "Run the tests"], ["step", "Edited: a.js"], ["agent", "Done, tests are green."]]);
    const codex = readTranscript(transcripts([cwd], { tool: "codex" })[0]);
    assert.equal(codex.title, "Bump the version");
    assert.deepEqual(codex.messages.map(({ role, text }) => [role, text]), [["user", "Bump the version"], ["step", "Command: npm version patch"], ["step", "Edited: package.json"], ["agent", "**1.0.1** is ready."]]);
    const sent = JSON.stringify([claude, codex]);
    for (const hidden of ["TOKEN=abc", "secret plan", "subagent", "hidden", "v1.0.1"]) assert.ok(!sent.includes(hidden), hidden + " reached the phone");
    // A permission menu drawn by the CLI becomes a question with numbered answers.
    assert.deepEqual(screenMenu(["╭────╮", "│ Bash command │", "│ npm publish │", "│ Do you want to proceed? │", "│ ❯ 1. Yes │", "│   2. Yes, and don't ask again │", "│   3. No, and tell Claude │", "╰────╯"]), { question: "Do you want to proceed?", options: [{ key: "1", label: "Yes" }, { key: "2", label: "Yes, and don't ask again" }, { key: "3", label: "No, and tell Claude" }] });
    assert.equal(screenMenu(["1. a list item in a reply", "2. another"]), null);
    // A fresh CLI asks to trust the folder first; the question is found even when it is not the last line,
    // a menu without a question still comes as a choice, and a numbered list in a reply is never a menu.
    assert.equal(screenMenu([" Quick safety check: Is this a project you created or one you trust? (Like your own code)", " Claude Code will be able to read files.", " ❯ 1. Yes, I trust this folder", "   2. No, exit", "", " Enter to confirm · Esc to cancel"]).question, "Quick safety check: Is this a project you created or one you trust?");
    assert.deepEqual(screenMenu(["> You are running Codex in /x", "› 1. Yes, allow Codex to work in this folder", "  2. No, ask me to approve edits"]).options.map((o) => o.key), ["1", "2"]);
    assert.equal(screenMenu(["Plan?", "1. foo", "2. bar", "", "> "]), null);
  } finally {
    for (const [key, value] of [["CLAUDE_CONFIG_DIR", saved.claude], ["CODEX_HOME", saved.codex]]) value === undefined ? delete process.env[key] : (process.env[key] = value);
    fs.rmSync(home, { recursive: true, force: true });
  }
  const calls = [];
  const gateway = new MobileGateway({ authenticate: (_, __, ___, need) => { calls.push(need); return { capabilities: [need] }; } }, { live: async () => [], chats: async (live) => [{ projectId: "p", live }], chat: async (_, args) => ({ projectId: args.projectId }), send: async (_, args) => ({ sent: args.text }) });
  const scoped = { data: { projects: [{ id: "p", name: "Project" }], agentSessions: [], approvals: [] } };
  assert.deepEqual((await gateway.request(scoped, "default", {}, "status.read")).chats, [{ projectId: "p", live: [] }]);
  assert.deepEqual(await gateway.request(scoped, "default", {}, "chat.read", { projectId: "p" }), { projectId: "p" });
  assert.deepEqual(await gateway.request(scoped, "default", {}, "chat.send", { projectId: "p", text: "continue" }), { sent: "continue" });
  assert.deepEqual(calls, ["read", "interact", "interact"]);
});

test("the iOS plugin moves window creation to Expo's scene delegate, which iOS 27 requires", () => {
  const { adoptScenes } = require("../apps/mobile/plugins/with-scene-lifecycle.js");
  // Normalised first: a Windows checkout already has CRLF endings; both forms are checked below.
  const template = fs.readFileSync(new URL("./fixtures/expo-AppDelegate.swift", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const adopted = adoptScenes(template);
  assert.match(adopted, /class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider \{/);
  assert.doesNotMatch(adopted, /startReactNative|UIScreen\.main\.bounds/);
  assert.match(adopted, /var reactNativeFactory: RCTReactNativeFactory\?/);
  assert.match(adopted, /return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/);
  assert.equal(adoptScenes(template.replace(/\n/g, "\r\n")), adopted.replace(/\n/g, "\r\n"));
  assert.throws(() => adoptScenes("class Other {}"), /unexpected shape/);
});

test("a touch on the phone's desktop picture lands on the same spot of the computer's screen, zoomed or not", async () => {
  const { fit, toScreen, clampView, zoomAt, fromScreen, moveCursor, cover, follow } = await import("../apps/mobile/remote-math.js");
  const box = { width: 800, height: 400 };
  const rect = fit(box, { width: 1600, height: 1000 });
  assert.deepEqual(rect, { x: 80, y: 0, width: 640, height: 400 });
  const plain = { scale: 1, x: 0, y: 0 };
  assert.deepEqual(toScreen({ x: 400, y: 200 }, box, rect, plain), { x: 0.5, y: 0.5 });
  assert.deepEqual(toScreen({ x: 80, y: 0 }, box, rect, plain), { x: 0, y: 0 });
  assert.equal(toScreen({ x: 40, y: 200 }, box, rect, plain), null, "the black bars beside the picture are not the screen");
  // Pinching around a point keeps that point under the fingers.
  const focal = { x: 600, y: 100 };
  const before = toScreen(focal, box, rect, plain);
  const zoomed = zoomAt(plain, focal, 2, { x: 0, y: 0 }, box, rect);
  assert.equal(zoomed.scale, 2);
  const after = toScreen(focal, box, rect, zoomed);
  assert.ok(Math.abs(after.x - before.x) < 1e-9 && Math.abs(after.y - before.y) < 1e-9);
  assert.deepEqual(clampView({ scale: 9, x: 5000, y: -5000 }, box, rect), { scale: 4, x: 880, y: -600 });
  assert.deepEqual(clampView({ scale: 0.5, x: 30, y: 30 }, box, rect), { scale: 1, x: 0, y: 0 });
  // The mouse pointer: drawn where toScreen reads it back, moved like a trackpad, never off the screen.
  for (const shown of [plain, { scale: 2, x: -30, y: 10 }]) {
    const spot = fromScreen({ x: 0.3, y: 0.6 }, box, rect, shown), back = toScreen(spot, box, rect, shown);
    assert.ok(Math.abs(back.x - 0.3) < 1e-9 && Math.abs(back.y - 0.6) < 1e-9);
  }
  const moved = moveCursor({ x: 0.5, y: 0.5 }, { x: 64, y: 0 }, rect, plain, 1);
  assert.ok(Math.abs(moved.x - (0.5 + 64 / rect.width)) < 1e-9 && moved.y === 0.5);
  assert.deepEqual(moveCursor({ x: 0.99, y: 0.01 }, { x: 500, y: -500 }, rect, plain), { x: 1, y: 0 });
  // Locked Mouse fills the phone: the picture covers the box and moves so the pointer never leaves the screen.
  const scale = cover(box, rect);
  assert.ok(rect.width * scale >= box.width - 1e-9 && rect.height * scale >= box.height - 1e-9);
  for (const spot of [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.5, y: 0.02 }, { x: 0.97, y: 0.5 }]) {
    const shown = follow(spot, box, rect, { scale, x: 0, y: 0 }), at = fromScreen(spot, box, rect, shown);
    assert.ok(at.x >= 0 && at.x <= box.width && at.y >= 0 && at.y <= box.height, "pointer stays on the phone screen");
  }
});
