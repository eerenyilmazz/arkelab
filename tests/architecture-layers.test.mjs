import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// ADR-007: dependencies point inward (infrastructure → application → domain).
const ROOT = path.resolve("electron");
const NODE_SIDE_EFFECTS = ["fs", "child_process", "net", "http", "https", "worker_threads", "dgram", "tls"];
const rules = {
  domain: { layers: ["application", "infrastructure"], modules: ["electron", ...NODE_SIDE_EFFECTS] },
  application: { layers: ["infrastructure"], modules: ["electron"] },
};

const requires = (file) => [...fs.readFileSync(file, "utf8").matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".cjs")).map((f) => path.join(dir, f)) : []);

for (const [layer, rule] of Object.entries(rules)) {
  test(layer + " modules only depend inward", () => {
    for (const file of files(path.join(ROOT, layer))) {
      for (const target of requires(file)) {
        const name = path.relative(ROOT, file);
        if (target.startsWith(".")) {
          const resolved = path.relative(ROOT, path.resolve(path.dirname(file), target));
          const top = resolved.split(path.sep)[0];
          assert.ok(top === layer || top === "domain" || (layer === "application" && top === "application"), name + " must not require " + target);
          assert.ok(!rule.layers.includes(top), name + " must not require " + target);
        } else {
          const bare = target.replace(/^node:/, "").split("/")[0];
          assert.ok(!rule.modules.includes(bare), name + " must not require " + target);
        }
      }
    }
  });
}
