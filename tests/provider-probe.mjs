import { installStateWait } from "./wait-state.mjs";
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(".test-artifacts");
const env = {
  ...process.env,
  ARKELAB_DATA_DIR: fs.mkdtempSync(path.join(root, "probe-")),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["."], env });
const results = [];
try {
  const page = await app.firstWindow();
  installStateWait(page);
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [process.cwd()],
    });
  });
  await page.getByRole("button", { name: "Link project", exact: true }).click();
  await page
    .getByRole("heading", { name: "ArkeLab", exact: true, level: 2 })
    .waitFor();
  const state = await page.evaluate(() => window.arke.call("state"));
  await page.getByRole("button", { name: "Terminals", exact: true }).click();
  for (const provider of ["claude", "codex"]) {
    await page
      .getByRole("button", {
        name: provider === "claude" ? "Claude Code" : "Codex",
        exact: true,
      })
      .click();
    await page.waitForFunction(async (provider) => {
      const s = (await window.arke.call("state")).sessions.at(-1);
      return s?.provider === provider && s.status === "running";
    }, provider);
    await page.locator(".xterm").waitFor();
    const s = await page.evaluate(async () =>
      (await window.arke.call("state")).sessions.at(-1),
    );
    await page.waitForFunction(
      async (id) =>
        (await window.arke.call("terminal:buffer", { id })).length > 150,
      s.id,
      { timeout: 20000 },
    );
    await new Promise((r) => setTimeout(r, 5000));
    const output = await page.evaluate(
      (id) => window.arke.call("terminal:buffer", { id }),
      s.id,
    );
    const cleaned = output.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
    fs.writeFileSync(path.join(root, provider + "-startup.txt"), cleaned);
    await page.screenshot({ path: path.join(root, provider + "-tui.png") });
    results.push({
      provider,
      started: true,
      outputCharacters: output.length,
      hasCommandNotFound:
        /not recognized|CommandNotFoundException/i.test(cleaned),
    });
    await page.evaluate(
      (id) => window.arke.call("terminal:stop", { id }),
      s.id,
    );
    await page.waitForFunction(
      async (id) =>
        (await window.arke.call("state")).sessions.find((s) => s.id === id)
          ?.status === "exited",
      s.id,
    );
  }
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  for (const [w, h] of [
    [1512, 980],
    [1024, 768],
    [390, 844],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({
      path: path.join(root, `overview-${w}.png`),
      fullPage: true,
    });
    const dimensions = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      font: document.fonts.check('13px "Manrope Variable"'),
    }));
    results.push({ viewport: w, ...dimensions });
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await app.close();
}
