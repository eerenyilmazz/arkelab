const { createHash } = require("node:crypto");

// Keys the phone may press besides plain text. Letters and digits are allowed with modifiers (shortcuts).
const NAMED_KEYS = new Set(["enter", "backspace", "delete", "tab", "escape", "space", "up", "down", "left", "right", "home", "end", "pageup", "pagedown", "f5"]);
const MODIFIERS = new Set(["command", "control", "shift", "alt"]);
const BUTTONS = new Set(["left", "right"]);

const unit = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) throw Error("Invalid screen position");
  return value;
};

// Validates one input event from the phone; positions are fractions (0–1) of the shared screen.
function inputEvent(event) {
  const type = event?.type;
  if (type === "click") return { type, x: unit(event.x), y: unit(event.y), button: BUTTONS.has(event.button) ? event.button : "left", double: event.double === true };
  if (type === "down" || type === "move" || type === "up") return { type, x: unit(event.x), y: unit(event.y) };
  if (type === "scroll") {
    const amount = (value) => (Number.isFinite(value) ? Math.max(-50, Math.min(50, Math.round(value))) : 0);
    return { type, dx: amount(event.dx), dy: amount(event.dy), x: unit(event.x), y: unit(event.y) };
  }
  if (type === "text") {
    if (typeof event.text !== "string" || !event.text || event.text.length > 500) throw Error("Text must be 1–500 characters");
    return { type, text: event.text };
  }
  if (type === "key") {
    const key = String(event.key || "").toLowerCase();
    const modifiers = [...new Set(Array.isArray(event.modifiers) ? event.modifiers : [])];
    if (!NAMED_KEYS.has(key) && !/^[a-z0-9]$/.test(key)) throw Error("Key not supported");
    if (modifiers.some((m) => !MODIFIERS.has(m))) throw Error("Key not supported");
    return { type, key, modifiers };
  }
  throw Error("Screen operation not supported");
}

// The phone's view of this computer's main screen and its mouse/keyboard. capture() returns the screen
// as a NativeImage; input is a libnut-like module. onActive is told when a phone starts or stops using it.
class MobileDesktop {
  constructor({ capture, input, permissions, onActive = () => {}, idle = 6000, platform = process.platform }) {
    this.platform = platform;
    this.capture = capture;
    this.input = input;
    this.permissions = permissions;
    this.onActive = onActive;
    this.idle = idle;
    this.device = null;
    this.timer = null;
    this.held = false;
  }
  touch(device) {
    const changed = this.device?.id !== device.id;
    this.device = { id: device.id, name: device.name };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.end(), this.idle);
    this.timer.unref?.();
    if (changed) this.onActive(this.device);
  }
  // Ends the phone's session now (the desktop's stop button, or the phone going quiet).
  end() {
    clearTimeout(this.timer);
    if (this.held) { try { this.input().mouseToggle("up", "left"); } catch {} this.held = false; }
    if (this.device) { this.device = null; this.onActive(null); }
  }
  // since: the previous frame's hash, so an unchanged screen is not sent again.
  async frame(device, { width = 1280, quality = 60, since = null } = {}) {
    const size = Math.max(480, Math.min(1920, Math.round(Number(width) || 1280)));
    // Capturing first is what makes macOS ask for (and list ArkeLab under) Screen Recording; without it
    // the picture holds only the wallpaper, so the reason is reported instead.
    const image = await this.capture(size);
    if (this.platform === "darwin" && this.permissions().screen !== "granted") throw Error("Screen Recording permission is off on this computer: turn ArkeLab on in System Settings → Privacy & Security → Screen & System Audio Recording, then restart ArkeLab");
    if (!image || image.isEmpty()) throw Error("Could not take a screenshot");
    this.touch(device);
    const jpeg = image.toJPEG(Math.max(30, Math.min(85, Math.round(Number(quality) || 60))));
    const hash = createHash("sha1").update(jpeg).digest("hex").slice(0, 16);
    const { width: w, height: h } = image.getSize();
    if (since === hash) return { hash, unchanged: true, width: w, height: h };
    return { hash, width: w, height: h, image: jpeg.toString("base64") };
  }
  async send(device, raw) {
    const event = inputEvent(raw);
    if (!this.permissions().input) throw Error("Accessibility permission is off on this computer: turn ArkeLab on in System Settings → Privacy & Security → Accessibility");
    this.touch(device);
    const input = this.input();
    const at = () => {
      const { width, height } = input.getScreenSize();
      input.moveMouse(Math.round(event.x * (width - 1)), Math.round(event.y * (height - 1)));
    };
    switch (event.type) {
      case "click": at(); input.mouseClick(event.button, event.double); break;
      case "down": at(); input.mouseToggle("down", "left"); this.held = true; break;
      case "move": at(); break;
      case "up": at(); input.mouseToggle("up", "left"); this.held = false; break;
      case "scroll": at(); input.scrollMouse(event.dx, event.dy); break;
      case "text": input.typeString(event.text); break;
      case "key": {
        // ⌘ shortcuts from the phone are Ctrl shortcuts on Windows and Linux.
        const modifiers = this.platform === "darwin" ? event.modifiers : event.modifiers.map((m) => (m === "command" ? "control" : m));
        modifiers.length ? input.keyTap(event.key, [...new Set(modifiers)]) : input.keyTap(event.key);
        break;
      }
    }
    return { ok: true };
  }
}

module.exports = { MobileDesktop, inputEvent };
