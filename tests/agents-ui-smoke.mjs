import { _electron as electron } from "playwright";
import { installStateWait } from "./wait-state.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve(".test-artifacts");
fs.mkdirSync(root, { recursive: true });
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(root, "agents-ui-")),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ app }) => {
    const path = process.getBuiltinModule("node:path"),
      requireLocal = process
        .getBuiltinModule("node:module")
        .createRequire(path.join(app.getAppPath(), "electron", "main.cjs"));
    class CodexRpc extends requireLocal("node:events").EventEmitter {
      async close() {
        this.emit("closed", 0);
      }
    }
    const { Agents } = requireLocal("./agents.cjs"),
      originalConnect = Agents.prototype.connect;
    Agents.prototype.connect = function (...args) {
      this.factory = () => new CodexRpc();
      return originalConnect.apply(this, args);
    };
    // UI evidence uses an in-memory transport; no provider process or model is started.
    CodexRpc.prototype.initialize = async () => ({
      userAgent: "ArkeLab UI fixture",
    });
    CodexRpc.prototype.call = async function (method) {
      if (method === "thread/start" || method === "thread/resume")
        return { thread: { id: "fixture-thread" }, model: "fixture-model" };
      if (method === "turn/start") {
        this.emit("message", {
          method: "turn/started",
          params: { threadId: "fixture-thread", turn: { id: "fixture-turn" } },
        });
        this.emit("message", {
          method: "item/started",
          params: {
            threadId: "fixture-thread",
            turnId: "fixture-turn",
            item: {
              id: "fixture-item",
              type: "commandExecution",
              command: "npm run check",
              cwd: process.cwd(),
            },
          },
        });
        this.emit("message", {
          id: 77,
          method: "item/commandExecution/requestApproval",
          params: {
            threadId: "fixture-thread",
            turnId: "fixture-turn",
            itemId: "fixture-item",
            command: "npm run check",
            cwd: process.cwd(),
            reason: "Approval is required before running the test command",
          },
        });
        return { turn: { id: "fixture-turn" } };
      }
      if (method === "account/rateLimits/read")
        return {
          rateLimits: {
            limitId: "fixture-only",
            primary: { usedPercent: 12, resetsAt: 1792420000 },
            secondary: null,
          },
        };
      return {};
    };
    CodexRpc.prototype.write = function (message) {
      if (message.id === 77 && message.result) {
        this.emit("message", {
          method: "serverRequest/resolved",
          params: { threadId: "fixture-thread", requestId: 77 },
        });
        this.emit("message", {
          method: "thread/tokenUsage/updated",
          params: {
            threadId: "fixture-thread",
            turnId: "fixture-turn",
            tokenUsage: {
              total: {
                inputTokens: 120,
                outputTokens: 40,
                cachedInputTokens: 20,
              },
            },
          },
        });
        this.emit("message", {
          method: "item/completed",
          params: {
            threadId: "fixture-thread",
            turnId: "fixture-turn",
            item: {
              id: "fixture-message",
              type: "agentMessage",
              text: "The UI protocol scenario finished; no real model was run.",
            },
          },
        });
        this.emit("message", {
          method: "turn/completed",
          params: {
            threadId: "fixture-thread",
            turn: { id: "fixture-turn", status: "completed" },
          },
        });
      }
    };
  });
  const nav = (name) =>
    page.getByRole("navigation").getByRole("button", { name, exact: true });
  await nav("Agent events").click();
  await page.getByRole("button", { name: "Open Codex connection" }).click();
  await page
    .getByLabel("Programmatic agent input")
    .fill("Review the existing tests and report the result");
  await page
    .getByRole("button", { name: "Start task · Uses a model" })
    .click();
  await page
    .getByRole("heading", { name: "Waiting for your approval for this operation" })
    .waitFor();
  for (const width of [1512, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.mouse.move(1, 1);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      for (const e of document.querySelectorAll(".sidebar,.canvas,.workarea"))
        e.scrollTo(0, 0);
    });
    await page.screenshot({
      path: path.join(root, `agents-approval-${width}-v03.png`),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  await nav("Overview").click();
  await page
    .getByRole("button", { name: "Review the operation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Allow only this operation" })
    .click();
  await page.waitForFunction(async () =>
    (await window.arke.call("state")).approvals.every(
      (a) => a.status !== "pending",
    ),
  );
  await page
    .getByRole("button", { name: "Read quota info from the provider" })
    .click();
  const state = await page.evaluate(() => window.arke.call("state"));
  assert.equal(state.usage[0].input, 120);
  assert.equal(state.usage[0].output, 40);
  await page
    .getByRole("button", { name: "Close connection", exact: true })
    .click();
  console.log(
    "Agents UI smoke PASS: simulated protocol approval/dashboard/usage/quota; no real model inference",
  );
} finally {
  await app.close();
}
