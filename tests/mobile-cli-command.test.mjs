import { test } from "node:test";
import assert from "node:assert/strict";
import commands from "../electron/mobile-cli-command.cjs";

test("mobile CLI input opens the native slash menu and types named commands before Enter", async () => {
  const sent = [];
  const type = value => commands.typeSlash(key => sent.push(key), value, () => true, async () => {});
  assert.equal(await type("/"), true);
  assert.deepEqual(sent.splice(0), ["/"]);
  assert.equal(await type("/help"), true);
  assert.deepEqual(sent.splice(0), ["/", "h", "e", "l", "p", "\r"]);
  assert.equal(await type("/skills:list search"), true);
  assert.equal(sent.join(""), "/skills:list search\r");
  assert.equal(commands.slashCommand("/some/local/path"), false);
});

test("replaced mobile CLI never receives the remaining command or Enter", async () => {
  const sent = [];
  const result = await commands.typeSlash(key => sent.push(key), "/help", () => !sent.length, async () => {});
  assert.equal(result, false);
  assert.deepEqual(sent, ["/"]);
});
