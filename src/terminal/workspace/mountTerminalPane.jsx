import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { terminalCache } from './terminalCache.js';
import { createResizeDebouncedCall, shouldFit } from './resizeDebounce.js';
let registeredPane = null;
export function registerTerminalPane(component) {
  registeredPane = component;
}
function resolveTerminalPane() {
  if (!registeredPane) throw Error('TerminalPane is not registered');
  return registeredPane;
}
function nudgeFit(host) {
  const mount = host.querySelector?.('.terminal-mount');
  if (!mount || !shouldFit(mount.clientWidth, mount.clientHeight)) return;
  const previous = mount.style.width;
  mount.style.width = Math.max(2, mount.clientWidth - 1) + 'px';
  requestAnimationFrame(() => {
    mount.style.width = previous;
  });
}
export function mountTerminalPane({ host, getSession, getCall, appearance, autoFocus = false }) {
  const root = createRoot(host);
  const Pane = resolveTerminalPane();
  const call = createResizeDebouncedCall((action, args, background) => getCall()(action, args, background));
  const render = () => {
    const session = getSession();
    if (!session) return;
    root.render(<Pane session={session} call={call} autoFocus={autoFocus} appearance={appearance} />);
  };
  render();
  return {
    update: render,
    focus() {
      host.querySelector?.('.xterm-helper-textarea')?.focus();
    },
    fit() {
      nudgeFit(host);
    },
    dispose() {
      call.cancel();
      root.unmount();
    },
  };
}
export function CachedTerminalPane({ session, call, autoFocus = false, appearance }) {
  const slot = useRef(null);
  const latest = useRef({ session, call, autoFocus, appearance });
  latest.current = { session, call, autoFocus, appearance };
  useEffect(() => {
    const attached = terminalCache.attach({
      sessionId: session.id,
      container: slot.current,
      createTerminal: (_id, host) => mountTerminalPane({
        host,
        appearance: latest.current.appearance,
        autoFocus: latest.current.autoFocus,
        getSession: () => latest.current.session,
        getCall: () => latest.current.call,
      }),
    });
    terminalCache.fit(session.id);
    return () => attached.release();
  }, [session.id]);
  useEffect(() => {
    terminalCache.update(session.id);
  }, [session.id, session.name, session.provider]);
  return <div ref={slot} className="terminal-cache-slot" data-session-id={session.id} />;
}
export function TerminalCacheRetention({ sessions }) {
  const ids = (sessions || []).filter((session) => session.status === 'running').map((session) => session.id).join('\n');
  useEffect(() => {
    terminalCache.retain(ids ? ids.split('\n') : []);
  }, [ids]);
  return null;
}
