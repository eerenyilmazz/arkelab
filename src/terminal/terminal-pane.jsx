import React, { useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { msg } from "../i18n.mjs";
import { bindTerminalMouseScale } from "../terminal-geometry.mjs";
import { createTerminal } from "./create-terminal.mjs";
import { registerTerminalRuntime } from "./runtime-registry.mjs";
import { themes } from "./themes.mjs";
import { loadTerminalPreferences, readTerminalSettings, saveTerminalPreferences, subscribeTerminalSettings, currentTerminalSettings } from "./terminal-settings.mjs";
const themeOptions = Object.entries(themes).map(([id, entry]) => ({ id, name: entry.name }));
export function formatSearchStatus(event, query) {
  if (!query) return "";
  if (!event || event.resultCount === 0) return msg("m_3b8fa10b812b6dba");
  if (event.resultIndex < 0) return msg("m_abae29434ba0b0d1");
  return msg("m_0907f4dfb304a106", { value0: event.resultIndex + 1, value1: event.resultCount });
}
export function TerminalPane({ session, call, autoFocus = true, appearance }) {
  const ref = useRef(null);
  const instance = useRef(null);
  const callRef = useRef(call);
  const searchRef = useRef(null);
  const queryRef = useRef("");
  const onSearchRef = useRef(() => {});
  const settingsRef = useRef(readTerminalSettings(currentTerminalSettings() ?? undefined));
  callRef.current = call;
  const [settings, setSettings] = useState(() => settingsRef.current);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchStatus, setSearchStatus] = useState("");
  const [notice, setNotice] = useState("");
  const [menu, setMenu] = useState(null);
  const [hasSelection, setHasSelection] = useState(false);
  const [fontDraft, setFontDraft] = useState(null);
  settingsRef.current = settings;
  queryRef.current = query;
  onSearchRef.current = (event) => {
    if (appearance === "workspace") window.dispatchEvent(new CustomEvent("arke:terminal-search-results", { detail: { id: session.id, event } }));
    else setSearchStatus(formatSearchStatus(event, queryRef.current));
  };
  useEffect(() => {
    let alive = true;
    loadTerminalPreferences((...args) => callRef.current(...args));
    return subscribeTerminalSettings((next) => { if (alive) setSettings(next); });
  }, [session.id]);
  useEffect(() => { instance.current?.applySettings(settings); }, [settings]);
  useEffect(() => {
    const host = ref.current;
    if (!host) return undefined;
    let alive = true;
    let ready = false;
    let replayReplies = false;
    const queued = [];
    const runtime = createTerminal({
      host,
      appearance,
      provider: session.provider,
      getSettings: () => settingsRef.current,
      call: (...args) => callRef.current(...args),
      onSearchResults: (event) => onSearchRef.current(event),
      onSelectionChange: (selected) => { if (alive) setHasSelection(selected); },
      onNotice: (kind) => { if (alive && kind === "truncated") setNotice(msg("m_1878bb78184756c8")); },
      confirmMultiline: (prepared) => {
        try { return window.confirm(msg("m_c9b002ed68aa3472", { value0: prepared.lineCount })); }
        catch { return false; }
      },
    });
    instance.current = runtime;
    const cacheHost = host.closest(".terminal-cache-host");
    if (cacheHost) {
      cacheHost.dataset.terminalCreates = String(Number(cacheHost.dataset.terminalCreates || 0) + 1);
      cacheHost.__arkeSetPanelVisible = (visible) => runtime.setPanelVisible(visible);
      if (cacheHost.dataset.panelVisible === "false") runtime.setPanelVisible(false);
    }
    const unregister = registerTerminalRuntime(session.id, runtime);
    const term = runtime.term;
    const bridge = window.arke;
    const unsub = bridge?.onTerminal?.((event) => {
      if (event.id !== session.id) return;
      if (!ready) {
        queued.push(event);
        return;
      }
      if (event.data) term.write(event.data);
      if (event.connectionLost) term.writeln("\r\n[Supervisor connection lost. Close and reopen the app to reconnect to the live process.]");
      if (event.exitCode !== undefined) term.writeln("\r\n[Session ended: " + event.exitCode + "]");
    });
    const pendingInput = [];
    const flushInput = () => {
      if (!(ready || replayReplies) || pendingInput.length === 0) return;
      const payload = pendingInput.join("");
      pendingInput.length = 0;
      callRef.current("terminal:write", { id: session.id, data: payload });
    };
    callRef.current("terminal:snapshot", { id: session.id }, true).then((snapshot) => {
      if (!alive) return;
      replayReplies = snapshot?.fresh === true;
      flushInput();
      const replay = Array.isArray(snapshot?.replay) && snapshot.replay.length ? snapshot.replay : [{ data: snapshot?.buffer || "", cols: snapshot?.cols || 100, rows: snapshot?.rows || 28 }];
      const writeFrame = (index) => {
        if (!alive) return;
        if (index < replay.length) {
          const frame = replay[index];
          if (Number.isInteger(frame.cols) && frame.cols >= 2 && frame.cols <= 500 && Number.isInteger(frame.rows) && frame.rows >= 1 && frame.rows <= 200) term.resize(frame.cols, frame.rows);
          term.write(frame.data || "", () => writeFrame(index + 1));
          return;
        }
        term.write("", () => {
          if (!alive) return;
          ready = true;
          replayReplies = false;
          host.dataset.inputReady = "true";
          flushInput();
          for (const event of queued) {
            if (event.data && event.seq > (snapshot?.seq || 0)) term.write(event.data);
            if (event.exitCode !== undefined) term.writeln("\r\n[Session ended: " + event.exitCode + "]");
          }
          queued.length = 0;
          term.write("", () => { if (alive) scheduleFit(); });
        });
      };
      writeFrame(0);
    });
    const data = term.onData((payload) => {
      if (ready || replayReplies) {
        callRef.current("terminal:write", { id: session.id, data: payload });
        return;
      }
      pendingInput.push(payload);
    });
    let fitFrame = 0;
    let lastGrid = "";
    const resizeTerminal = () => {
      fitFrame = 0;
      if (!alive || !ready || !host.isConnected || host.clientWidth < 2 || host.clientHeight < 2) return;
      runtime.fit.fit();
      const grid = term.cols + "x" + term.rows;
      if (grid === lastGrid) return;
      lastGrid = grid;
      callRef.current("terminal:resize", { id: session.id, cols: term.cols, rows: term.rows }, true);
    };
    const scheduleFit = () => {
      cancelAnimationFrame(fitFrame);
      fitFrame = requestAnimationFrame(resizeTerminal);
    };
    runtime.refit = scheduleFit;
    const observer = new ResizeObserver(scheduleFit);
    const unbindMouse = bindTerminalMouseScale(host);
    observer.observe(host);
    scheduleFit();
    document.fonts?.ready.then(() => { if (alive) scheduleFit(); });
    if (autoFocus) term.focus();
    const onContextMenu = (event) => {
      if (!host.contains(event.target)) return;
      event.preventDefault();
      if (settingsRef.current.rightClickPastes) {
        term.clearSelection();
        void runtime.paste();
        return;
      }
      const x = event.arkeScreenX ?? event.clientX;
      const y = event.arkeScreenY ?? event.clientY;
      setMenu({ x: Math.max(8, Math.min(x, window.innerWidth - 200)), y: Math.max(8, Math.min(y, window.innerHeight - 220)) });
    };
    host.addEventListener("contextmenu", onContextMenu);
    return () => {
      alive = false;
      host.removeEventListener("contextmenu", onContextMenu);
      observer.disconnect();
      cancelAnimationFrame(fitFrame);
      unbindMouse();
      unsub?.();
      unregister();
      data.dispose();
      if (cacheHost?.__arkeSetPanelVisible) delete cacheHost.__arkeSetPanelVisible;
      runtime.dispose();
      instance.current = null;
    };
  }, [session.id, appearance, autoFocus, session.provider]);
  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const onKey = (event) => { if (event.key === "Escape") close(); };
    const onPointer = (event) => { if (!event.target.closest?.(".terminal-context-menu")) close(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [menu]);
  const commit = (patch) => { void saveTerminalPreferences((...args) => callRef.current(...args), patch); };
  const findFirst = () => {
    const runtime = instance.current;
    if (!runtime) return;
    runtime.clearSearch();
    if (!query.trim()) { setSearchStatus(""); return; }
    runtime.findNext(query);
  };
  const findStep = (direction) => {
    const runtime = instance.current;
    if (!runtime || !query.trim()) return;
    if (direction === "previous") runtime.findPrevious(query);
    else runtime.findNext(query);
  };
  const theme = themes[settings.theme]?.theme ?? themes["arkelab-dark"].theme;
  return (
    <section className="terminal-pane" data-theme={settings.theme} data-font-size={settings.fontSize}>
      {appearance !== "workspace" && <div className="terminal-controls">
        <details className="terminal-search" open={searchOpen} onToggle={(event) => setSearchOpen(event.currentTarget.open)}>
          <summary>{msg("m_ca0be8acfad9ea64")}</summary>
          <form className="inline-form" onSubmit={(event) => { event.preventDefault(); findFirst(); }}>
            <input ref={searchRef} aria-label={msg("m_75cc1e54e007efc5")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={msg("m_75cc1e54e007efc5")} />
            <button type="submit">{msg("m_17233932ffda3493")}</button>
            <button type="button" onClick={() => findStep("previous")}>{msg("m_f1d48e85474ecc17")}</button>
            <button type="button" onClick={() => findStep("next")}>{msg("m_ffe6922f532926b6")}</button>
          </form>
        </details>
        <button type="button" onClick={() => call("terminal:write", { id: session.id, data: "\x03" })}>{msg("m_24faa015556161b1")}</button>
        <label>
          {msg("m_3a7205d8e68909e2")}
          <select aria-label={msg("m_3a7205d8e68909e2")} value={settings.theme} onChange={(event) => commit({ theme: event.target.value })}>
            {themeOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label>
          {msg("m_77c612a76156e95e")}
          <input aria-label={msg("m_77c612a76156e95e")} type="number" min={8} max={32} step={1} value={fontDraft ?? settings.fontSize} onChange={(event) => { setFontDraft(event.target.value); const value = Number(event.target.value); if (Number.isInteger(value) && value >= 8 && value <= 32) commit({ fontSize: value }); }} onBlur={() => setFontDraft(null)} />
        </label>
        <details className="terminal-settings-details">
          <summary>{msg("m_e7115a299c106d51")}</summary>
          <div className="terminal-settings">
            <label><input type="checkbox" checked={settings.copyOnSelect} onChange={(event) => commit({ copyOnSelect: event.target.checked })} />{msg("m_5cfc740a7cbd37c8")}</label>
            <label><input type="checkbox" checked={settings.rightClickPastes} onChange={(event) => commit({ rightClickPastes: event.target.checked })} />{msg("m_710b55b9b231aec9")}</label>
            <label><input type="checkbox" checked={settings.warnMultilinePaste} onChange={(event) => commit({ warnMultilinePaste: event.target.checked })} />{msg("m_951512907ba621e2")}</label>
            <label><input type="checkbox" checked={settings.macOptionIsMeta} onChange={(event) => commit({ macOptionIsMeta: event.target.checked })} />{msg("m_94881099a6f2d1e7")}</label>
          </div>
        </details>
        {(searchStatus || notice) && <small aria-live="polite">{searchStatus}{searchStatus && notice ? " " : ""}{notice}</small>}
      </div>}
      <div className="terminal-surface" style={{ background: theme.background, color: theme.foreground }}>
        {session.provider === "codex" && <div className="terminal-provider-watermark" aria-hidden="true" />}
        <div className="terminal-mount" ref={ref} />
      </div>
      {menu && (
        <div className="terminal-context-menu" role="menu" aria-label={msg("m_01fa674d92621d68")} style={{ left: menu.x, top: menu.y }}>
          <button type="button" role="menuitem" disabled={!hasSelection} onClick={() => { instance.current?.copySelection(); setMenu(null); }}>{msg("m_a8bcca42d9ce52ed")}</button>
          <button type="button" role="menuitem" onClick={() => { void instance.current?.paste(); setMenu(null); }}>{msg("m_172b43747c762195")}</button>
          <button type="button" role="menuitem" onClick={() => { instance.current?.selectAll(); setMenu(null); }}>{msg("m_ef0b6d89aaa327f0")}</button>
          <button type="button" role="menuitem" onClick={() => { instance.current?.clear(); setMenu(null); }}>{msg("m_e306951c12fec8b7")}</button>
          <button type="button" role="menuitem" onClick={() => { setMenu(null); if (appearance === "workspace") { window.dispatchEvent(new CustomEvent("arke:terminal-search", { detail: session.id })); return; } setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); }}>{msg("m_2356a14741e74ccc")}</button>
        </div>
      )}
    </section>
  );
}
