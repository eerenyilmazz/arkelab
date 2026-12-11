export const MIN_FIT_PX = 2;
export const RESIZE_DEBOUNCE_MS = 50;
export function shouldFit(width, height) {
  return Number.isFinite(width) && Number.isFinite(height) && width >= MIN_FIT_PX && height >= MIN_FIT_PX;
}
export function createResizeDebouncedCall(call, options = {}) {
  const delayMs = options.delayMs ?? RESIZE_DEBOUNCE_MS;
  const requestFrame = options.requestFrame || ((fn) => requestAnimationFrame(fn));
  const cancelFrame = options.cancelFrame || ((id) => cancelAnimationFrame(id));
  const schedule = options.schedule || ((fn, ms) => setTimeout(fn, ms));
  const clear = options.clear || ((id) => clearTimeout(id));
  const pending = new Map();
  function flushLater(id) {
    const slot = pending.get(id);
    if (!slot || slot.frame) return;
    slot.frame = requestFrame(() => {
      const current = pending.get(id);
      if (!current) return;
      current.frame = 0;
      if (current.timer) clear(current.timer);
      current.timer = schedule(() => {
        const latest = pending.get(id);
        pending.delete(id);
        if (!latest) return;
        latest.timer = 0;
        call('terminal:resize', latest.args, latest.background);
      }, delayMs);
    });
  }
  function wrapped(action, args, background) {
    if (action !== 'terminal:resize' || !args || typeof args.id !== 'string') return call(action, args, background);
    const id = args.id;
    const slot = pending.get(id) || { frame: 0, timer: 0, args, background };
    slot.args = args;
    slot.background = background;
    pending.set(id, slot);
    flushLater(id);
    return undefined;
  }
  wrapped.cancel = () => {
    for (const slot of pending.values()) {
      if (slot.frame) cancelFrame(slot.frame);
      if (slot.timer) clear(slot.timer);
    }
    pending.clear();
  };
  wrapped.pendingCount = () => pending.size;
  return wrapped;
}
