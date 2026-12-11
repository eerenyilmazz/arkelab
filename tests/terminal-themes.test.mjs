import test from "node:test";
import assert from "node:assert/strict";
import { TERMINAL_FONT_FAMILY, TERMINAL_MINIMUM_CONTRAST_RATIO, searchDecorations, themeById, themes, withAccent } from "../src/terminal/themes.mjs";
import { TERMINAL_THEME_IDS } from "../electron/terminal-settings.cjs";
const REQUIRED = ["background", "foreground", "cursor", "selectionBackground"];
test("ArkeLab Dark keeps the current terminal colors and every preset is a full JSON theme", () => {
  assert.equal(themes["arkelab-dark"].theme.background, "#151514");
  assert.equal(themes["arkelab-dark"].theme.foreground, "#e9e6df");
  assert.equal(themes["arkelab-dark"].theme.cursor, "#d6a584");
  assert.equal(themes["arkelab-dark"].theme.selectionBackground, "#4b413a");
  assert.deepEqual(Object.keys(themes), [...TERMINAL_THEME_IDS]);
  for (const [id, entry] of Object.entries(themes)) {
    assert.equal(typeof entry.name, "string", id);
    for (const [key, color] of Object.entries(entry.theme)) assert.match(color, /^#[0-9a-fA-F]{6}$/, `${id}.${key}`);
    for (const key of REQUIRED) assert.ok(entry.theme[key], id);
  }
  assert.equal(TERMINAL_FONT_FAMILY, '"SF Mono", Menlo, Monaco, Consolas, "Cascadia Mono", monospace');
  assert.equal(TERMINAL_MINIMUM_CONTRAST_RATIO, 4.5);
});
test("accent overrides only the cursor so a per-terminal color can be added later", () => {
  const themed = themeById("dracula", "#abcdef");
  assert.equal(themed.cursor, "#abcdef");
  assert.equal(themed.background, themes.dracula.theme.background);
  assert.equal(themes.dracula.theme.cursor, "#f8f8f2");
  assert.equal(withAccent(themes["one-dark"].theme, "").cursor, themes["one-dark"].theme.cursor);
  assert.throws(() => withAccent(themes["arkelab-light"].theme, "red"), /accent/);
  const decorations = searchDecorations(themes["solarized-dark"].theme);
  assert.equal(decorations.matchOverviewRuler, themes["solarized-dark"].theme.cursor);
  assert.equal(decorations.activeMatchColorOverviewRuler, themes["solarized-dark"].theme.foreground);
});
