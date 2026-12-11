const HOST_CLASS = 'terminal-cache-host';
export function createTerminalCache(options = {}) {
  const entries = new Map();
  const createHost = options.createHost || (() => document.createElement('div'));
  function attach(request) {
    const sessionId = request.sessionId;
    const container = request.container;
    if (!sessionId || !container || typeof request.createTerminal !== 'function') throw Error('A session and container are required for the terminal cache');
    let entry = entries.get(sessionId);
    let created = false;
    if (!entry) {
      const host = createHost();
      host.className = HOST_CLASS;
      host.dataset.sessionId = sessionId;
      const handle = request.createTerminal(sessionId, host) || {};
      entry = { sessionId, host, handle };
      entries.set(sessionId, entry);
      created = true;
    }
    if (entry.host.parentElement !== container) container.appendChild(entry.host);
    return {
      created,
      release() {
        const current = entries.get(sessionId);
        if (current === entry && entry.host.parentElement === container) entry.host.remove();
      },
    };
  }
  function release(sessionId) {
    const entry = entries.get(sessionId);
    if (!entry) return false;
    entry.handle.dispose?.();
    entry.host.remove?.();
    entries.delete(sessionId);
    return true;
  }
  return {
    attach,
    update(sessionId) {
      entries.get(sessionId)?.handle.update?.();
    },
    focus(sessionId) {
      entries.get(sessionId)?.handle.focus?.();
    },
    fit(sessionId) {
      entries.get(sessionId)?.handle.fit?.();
    },
    setVisible(sessionId, visible) {
      const entry = entries.get(sessionId);
      if (!entry) return false;
      entry.host.dataset.panelVisible = visible ? "true" : "false";
      entry.handle.setVisible?.(visible);
      entry.host.__arkeSetPanelVisible?.(visible);
      return true;
    },
    has(sessionId) {
      return entries.has(sessionId);
    },
    size() {
      return entries.size;
    },
    release,
    retain(sessionIds) {
      const live = new Set(sessionIds || []);
      for (const sessionId of [...entries.keys()]) if (!live.has(sessionId)) release(sessionId);
    },
  };
}
export const terminalCache = createTerminalCache();
