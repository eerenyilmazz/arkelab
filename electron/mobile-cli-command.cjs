const { setTimeout: wait } = require("node:timers/promises");

const slashCommand = (text) => /^\/(?:[a-z][\w:.-]{0,63}(?:[ \t][^\r\n]*)?)?$/i.test(text);

// CLI command menus react to typed keystrokes. A burst or bracketed paste can turn /help into chat text.
async function typeSlash(write, text, stillOpen, pause = wait) {
  if (!slashCommand(text)) throw Error("Invalid CLI command");
  const space = text.search(/[ \t]/);
  const command = space < 0 ? text : text.slice(0, space);
  const args = space < 0 ? "" : text.slice(space);
  for (const key of command) {
    if (!stillOpen()) return false;
    await write(key);
    await pause(25);
  }
  if (args && stillOpen()) await write(args);
  if (text === "/") return stillOpen(); // Leave the CLI’s own command menu open.
  await pause(120);
  if (!stillOpen()) return false;
  await write("\r");
  return true;
}
module.exports = { slashCommand, typeSlash };
