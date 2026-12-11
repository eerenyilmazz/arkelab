const { Terminal } = require("@xterm/headless");

// Phone view of a terminal. The PTY output is replayed into a headless emulator, so full-screen agent CLIs
// (Claude, Codex) read as the screen the desktop shows instead of a stream of cursor-movement escapes.
class MobileScreen {
  constructor(replay = [], scrollback = 500) {
    const first = replay[0] || { cols: 100, rows: 28 };
    this.term = new Terminal({ cols: first.cols, rows: first.rows, scrollback, allowProposedApi: true });
    for (const chunk of replay) this.feed(chunk.data, chunk.cols, chunk.rows);
  }

  feed(data, cols, rows) {
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows);
    this.term.write(data);
  }

  // The last lines of scrollback and screen, trailing blank lines dropped.
  lines(limit = 300) {
    return new Promise((resolve) => this.term.write("", () => {
      const buffer = this.term.buffer.active, lines = [];
      for (let i = Math.max(0, buffer.length - limit); i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? "");
      while (lines.length && !lines.at(-1).trim()) lines.pop();
      resolve(lines);
    }));
  }

  dispose() {
    this.term.dispose();
  }
}

// Keys the phone may send besides text: a digit picks an option of a numbered menu (shown as buttons),
// Ctrl+C interrupts the running work.
const MOBILE_KEYS = { "ctrl-c": "\x03", up: "\x1b[A", down: "\x1b[B", enter: "\r", escape: "\x1b", ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), String(n)])) };

module.exports = { MobileScreen, MOBILE_KEYS };
