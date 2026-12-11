// USD / 1M tokens. Standard API reference checked 2026-10-20; never a subscription invoice.
export const priceSources = {
  openai: "https://developers.openai.com/api/docs/pricing",
  claude: "https://platform.claude.com/docs/en/about-claude/pricing",
};
export const prices = {
  // Added 2026-10-24 from the OpenAI pricing page (Standard tier; long = above 272K input tokens).
  // OpenAI lists no cache-write charge, so write is billed as plain input.
  "gpt-5.6-sol": { provider: "codex", input: 4, cached: 0.4, write: 4, output: 20, long: { input: 8, cached: 0.8, write: 8, output: 30 } },
  "gpt-5.6-terra": { provider: "codex", input: 2, cached: 0.2, write: 2, output: 12, long: { input: 4, cached: 0.4, write: 4, output: 18 } },
  "gpt-5.6-luna": { provider: "codex", input: 0.2, cached: 0.02, write: 0.2, output: 1.2, long: { input: 0.4, cached: 0.04, write: 0.4, output: 1.8 } },
  "gpt-5.5": { provider: "codex", input: 5, cached: 0.5, write: 5, output: 30, long: { input: 10, cached: 1, write: 10, output: 45 } },
  "gpt-5.3-codex": {
    provider: "codex",
    input: 1.75,
    cached: 0.175,
    write: 1.75,
    output: 14,
  },
  "gpt-6.1-sol": {
    provider: "codex",
    input: 2,
    cached: 0.1,
    write: 2.5,
    output: 10,
    long: { input: 4, cached: 0.2, write: 5, output: 15 },
  },
  "gpt-6-astra": {
    provider: "codex",
    input: 10,
    cached: 1,
    write: 12.5,
    output: 50,
    long: { input: 20, cached: 2, write: 25, output: 75 },
  },
  "gpt-6-luna": {
    provider: "codex",
    input: 0.1,
    cached: 0.01,
    write: 0.125,
    output: 0.5,
    long: { input: 0.2, cached: 0.02, write: 0.25, output: 0.75 },
  },
  "claude-sonnet-5-5": {
    provider: "claude",
    input: 2,
    cached: 0.1,
    write: 2.5,
    writeHour: 4,
    output: 10,
    exclusive: true,
  },
  "claude-opus-5-5": {
    provider: "claude",
    input: 4,
    cached: 0.2,
    write: 5,
    writeHour: 8,
    output: 20,
    exclusive: true,
  },
  "claude-sonnet-4-6": {
    provider: "claude",
    input: 3,
    cached: 0.3,
    write: 3.75,
    writeHour: 6,
    output: 15,
    exclusive: true,
  },
};
const count = (n) => Number.isSafeInteger(n) && n >= 0;
export function usageCost(row) {
  // A local Ollama run costs no API provider anything.
  if (row.provider === "ollama")
    return { known: true, min: 0, max: 0, source: null, checkedAt: null, assumption: "Local Ollama run; no fee to an API provider. Model downloads, hardware and electricity costs are not included." };
  if (row.quality !== "measured" || !count(row.input) || !count(row.output))
    return { known: false, reason: "Usage not measured" };
  const price = Object.hasOwn(prices,row.model) ? prices[row.model] : null;
  if (!price || price.provider !== row.provider)
    return { known: false, reason: "No verified price for this model" };
  const cached = row.cachedInput,
    written = row.cacheWriteInput;
  if (
    (cached != null && !count(cached)) ||
    (written != null && !count(written))
  )
    return { known: false, reason: "Invalid cache measurement" };
  if (price.exclusive && (cached == null || written == null))
    return { known: false, reason: "Cache usage details missing" };
  if (!price.exclusive && (cached || 0) + (written || 0) > row.input)
    return { known: false, reason: "The cache total is larger than the input" };
  const calculations = (price.long ? [price, price.long] : [price]).map((p) => {
    if (price.exclusive)
      return [
        (row.input * p.input +
          cached * p.cached +
          written * p.write +
          row.output * p.output) /
          1e6,
        (row.input * p.input +
          cached * p.cached +
          written * (p.writeHour || p.write) +
          row.output * p.output) /
          1e6,
      ];
    const knownCached = cached || 0,
      knownWritten = written || 0,
      remaining = row.input - knownCached - knownWritten,
      possible = [
        p.input,
        ...(cached == null ? [p.cached] : []),
        ...(written == null ? [p.write] : []),
      ],
      base =
        knownCached * p.cached + knownWritten * p.write + row.output * p.output;
    return [
      (base + remaining * Math.min(...possible)) / 1e6,
      (base + remaining * Math.max(...possible)) / 1e6,
    ];
  });
  return {
    known: true,
    min: Math.min(...calculations.map((c) => c[0])),
    max: Math.max(...calculations.map((c) => c[1])),
    source: priceSources[price.provider === "codex" ? "openai" : "claude"],
    checkedAt: "2026-10-20",
    assumption:
      "Standard text API pricing; a range if cache/context details are missing. Extra tools, region, fast mode and subscription fees are not included.",
  };
}
export function summarizeCosts(rows) {
  let min = 0,
    max = 0,
    known = 0;
  for (const row of rows) {
    const cost = usageCost(row);
    if (cost.known) {
      min += cost.min;
      max += cost.max;
      known++;
    }
  }
  return { min, max, known, unknown: rows.length - known };
}
