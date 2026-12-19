import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const d = require("../electron/domain/project-definition.cjs");

test("commands must name existing npm scripts", () => {
  assert.deepEqual(d.buildCommands({ commands: { start: "dev", build: "" } }, { dev: "vite" }), { start: { type: "npm-script", name: "dev" } });
  assert.throws(() => d.buildCommands({ commands: { test: "missing" } }, { dev: "vite" }), /Npm script not found: missing/);
});

test("scope paths must be short, relative and stay inside the project", () => {
  const base = { doneCriteria: "", taskSource: "local" };
  assert.deepEqual(d.validateScope({ ...base, documents: ["docs/a.md"], paths: ["src"] }), { documents: ["docs/a.md"], paths: ["src"] });
  for (const bad of ["/etc", "C:\\x", "\\share", "a/../b", "x".repeat(201)]) assert.throws(() => d.validateScope({ ...base, paths: [bad] }), /relative paths/, bad);
  assert.throws(() => d.validateScope({ ...base, paths: Array(21).fill("a") }), /relative paths/);
  assert.throws(() => d.validateScope({ ...base, taskSource: "trello" }), /task source/);
  assert.throws(() => d.validateScope({ ...base, doneCriteria: "x".repeat(6001) }), /completion criteria/);
});

test("only schema 1 definitions can be updated", () => {
  d.assertSupportedSchema(null);
  d.assertSupportedSchema({ schema: 1 });
  assert.throws(() => d.assertSupportedSchema({ schema: 2 }), /schema not supported/);
});

test("the other provider's block is removed only when it is unambiguous", () => {
  const block = "<!-- arkelab:context:start -->\nx\n<!-- arkelab:context:end -->";
  assert.equal(d.withoutContextBlock("own\n" + block + "\ntail"), "own\n\ntail");
  assert.equal(d.withoutContextBlock("no block"), null);
  assert.equal(d.withoutContextBlock(null), null);
  assert.throws(() => d.withoutContextBlock(block + block), /ambiguous/);
  assert.throws(() => d.withoutContextBlock("<!-- arkelab:context:end --> <!-- arkelab:context:start -->"), /ambiguous/);
});

test("provider files are resolved per provider", () => {
  assert.deepEqual(d.selectedProviders("all"), ["codex", "claude", "gemini"]);
  assert.equal(d.instructionFile("claude"), "CLAUDE.md");
  assert.equal(d.otherInstructionFile("codex"), "CLAUDE.md");
  assert.equal(d.otherInstructionFile("claude"), "AGENTS.md");
  assert.equal(d.otherInstructionFile("gemini"), null);
  assert.equal(d.otherInstructionFile("all"), null);
  assert.throws(() => d.assertProvider("copilot"), /not supported/);
});

test("the definition keeps unknown existing fields and resets automation", () => {
  const out = d.buildDefinition({ custom: 1, automation: { autoStart: true } }, { commands: {}, paths: [], documents: [], pins: [], taskSource: "mixed", doneCriteria: "" });
  assert.equal(out.custom, 1);
  assert.deepEqual(out.automation, { autoStart: false, continueOnQuota: false });
  assert.equal(out.schema, 1);
});
