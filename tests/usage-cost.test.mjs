import { test } from "node:test";
import assert from "node:assert/strict";
import { usageCost, summarizeCosts } from "../src/usage-cost.mjs";
test("USD API references do not double-count cache or reasoning and never price unknown usage as free", () => {
  const base = {
    quality: "measured",
    provider: "codex",
    model: "gpt-5.3-codex",
    input: 1e6,
    output: 1e6,
    cachedInput: 500000,
    cacheWriteInput: 0,
    reasoningOutput: 400000,
  };
  const exact = usageCost(base);
  assert.equal(exact.min, 14.9625);
  assert.equal(exact.max, exact.min);
  const missing = usageCost({ ...base, cachedInput: null });
  assert.equal(missing.min, 14.175);
  assert.equal(missing.max, 15.75);
  assert.equal(usageCost({ ...base, cachedInput: 2e6 }).known, false);
  assert.equal(usageCost({ ...base, model: "unknown" }).known, false);
  assert.equal(usageCost({ ...base, quality: "estimated" }).known, false);
  const zero = usageCost({ ...base, input: 0, output: 0, cachedInput: 0 });
  assert.equal(zero.min, 0);
  assert.equal(zero.known, true);
  const claude = usageCost({
    ...base,
    provider: "claude",
    model: "claude-sonnet-5-5",
    cachedInput: 1e6,
    cacheWriteInput: 1e6,
  });
  assert.equal(claude.min, 14.6);
  assert.equal(claude.max, 16.1);
  assert.equal(
    usageCost({
      ...base,
      provider: "claude",
      model: "claude-sonnet-5-5",
      cachedInput: null,
    }).known,
    false,
  );
  const sum = summarizeCosts([base, { ...base, model: "unknown" }]);
  assert.equal(sum.known, 1);
  assert.equal(sum.unknown, 1);
  assert.equal(sum.min, exact.min);
});
