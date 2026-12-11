import { msg } from '../../i18n.mjs';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Shuffle, Activity,Asterisk, TimerReset, Bot, BotMessageSquare, Check, ChevronLeft, ChevronRight, ClipboardPaste, CodeXml, Columns2, Copy, Ellipsis, Eraser, Github, Hexagon, Image, Maximize2, MessageSquare, Minimize2, Minus, MousePointer2, Network, Palette, Paperclip, Pencil, Pin, PinOff, Plus, RotateCcw, Rows2, Search, Sparkles, Square, SquareTerminal, X } from 'lucide-react';
import { CachedTerminalPane } from './mountTerminalPane.jsx';
import { terminalCache } from './terminalCache.js';
import { isShortcutTargetAllowed, terminalShortcut } from './terminalShortcuts.js';
import { TAB_COLORS, TAB_ICONS, dropZone, tabColor, isLive, leaf, moveId, neighbourAfterClose, orderSessions, placeInTree, reconcileTree, removeLeaf, replaceId, replaceLeaf, setTreeRatio, shellLabel, tabIcon, tabTitle, treeLeaves, validTree } from './tabModel.js';
import { terminalRuntime } from '../runtime-registry.mjs';
import { formatSearchStatus } from '../terminal-pane.jsx';
import { livePmSession } from '../../project-pm.mjs';
import { layoutShortcutLabel } from '../terminal-keymap.mjs';
import { TERMINAL_FONTS, fontPlatform, fontStack, platformFonts, themes } from '../themes.mjs';
import { currentTerminalSettings, loadTerminalPreferences, readTerminalSettings, saveTerminalPreferences, subscribeTerminalSettings } from '../terminal-settings.mjs';
import './terminalWorkspace.css';
const SynapseWorkspace = React.lazy(() => import('../../components/synapse/SynapseWorkspace').then((module) => ({ default: module.SynapseWorkspace })));
const ICONS = { terminal: SquareTerminal, claude: Asterisk, 'claude-code': Bot, opencode: CodeXml, cursor: MousePointer2, copilot: Github, codex: Hexagon, gemini: Sparkles, agent: BotMessageSquare };
const ICON_LABELS = { terminal: 'Terminal', claude: 'Claude', 'claude-code': 'Claude Code', opencode: 'OpenCode', cursor: 'Cursor', copilot: 'Copilot', codex: 'Codex', gemini: 'Gemini', agent: 'Agent' };
const PROVIDERS = [['shell', 'Shell'], ['claude', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode'], ['gemini', 'Gemini CLI']];
const DEFAULT_LOOK = { theme: 'arkelab-dark', font: 'system', fontSize: 14, fixContrast: true };
function TabIcon({ name, size = 15 }) {
  const Icon = ICONS[name] || SquareTerminal;
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}
function waitForExit(id, timeout = 6000) {
  return new Promise((resolve) => {
    let unsubscribe = null;
    const timer = setTimeout(() => { unsubscribe?.(); resolve(false); }, timeout);
    unsubscribe = window.arke?.onTerminal?.((event) => {
      if (event.id !== id || event.exitCode === undefined) return;
      clearTimeout(timer);
      unsubscribe?.();
      resolve(true);
    }) || null;
  });
}
function useTerminalSettings(call) {
  const [settings, setSettings] = useState(() => readTerminalSettings(currentTerminalSettings() ?? undefined));
  useEffect(() => {
    loadTerminalPreferences(call);
    return subscribeTerminalSettings(setSettings);
  }, []);
  return settings;
}
function useDismiss(ref, onClose) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    const onPointer = (event) => { if (!ref.current?.contains(event.target)) onClose(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointer);
    };
  }, []);
}
// The split arrangement is a per-viewer convenience, so it lives in this window's storage.
function layoutKey(projectId) {
  return 'arke.terminalSplit.' + projectId;
}
function readLayout(projectId) {
  try {
    const value = JSON.parse(localStorage.getItem(layoutKey(projectId)) || 'null');
    return validTree(value) ? value : null;
  } catch {
    return null;
  }
}
function writeLayout(projectId, tree) {
  try {
    if (tree) localStorage.setItem(layoutKey(projectId), JSON.stringify(tree));
    else localStorage.removeItem(layoutKey(projectId));
  } catch {}
}
function TabMenu({ menu, session, onClose, onRename, onAppearance, onSplit, onCloseTerminal }) {
  const ref = useRef(null);
  const [position, setPosition] = useState({ left: menu.x, top: menu.y });
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setPosition({ left: Math.max(8, Math.min(menu.x, window.innerWidth - box.width - 8)), top: Math.max(8, Math.min(menu.y, window.innerHeight - box.height - 8)) });
  }, [menu.x, menu.y]);
  useDismiss(ref, onClose);
  const icon = tabIcon(session);
  const custom = session.color && !TAB_COLORS.includes(session.color);
  return <div ref={ref} className="tw-menu" role="menu" aria-label={msg("m_15aa1f586a0c2ca4")} style={position}>
    <strong className="tw-menu-title">{tabTitle(session)}</strong>
    <button type="button" role="menuitem" className="tw-menu-item" onClick={() => { onClose(); onRename(); }}><Pencil size={15} />{msg("m_2de7525d280c9872")}</button>
    <button type="button" role="menuitem" className="tw-menu-item" onClick={() => { onClose(); onAppearance({ pinned: !session.pinned }); }}>{session.pinned ? <PinOff size={15} /> : <Pin size={15} />}<span>{session.pinned ? msg("m_952c93deb51925d5") : msg("m_f13a9e558131188c")}</span></button>
    <button type="button" role="menuitem" className="tw-menu-item" onClick={() => { onClose(); onSplit('right'); }}><Columns2 size={15} />{msg("m_4d2910db483a5966")}</button>
    <button type="button" role="menuitem" className="tw-menu-item" onClick={() => { onClose(); onSplit('bottom'); }}><Rows2 size={15} />{msg("m_c8b09738ad6e7e08")}</button>
    <hr />
    <small className="tw-menu-label">{msg("m_708170f044f8c653")}</small>
    <div className="tw-swatches">
      {TAB_COLORS.map((color) => <button type="button" key={color} className={'tw-swatch' + (session.color === color ? ' selected' : '')} style={{ background: color }} aria-label={msg("m_c5d0288ad41b1833") + color} aria-pressed={session.color === color} onClick={() => onAppearance({ color })} />)}
      <label className={'tw-swatch tw-swatch-custom' + (custom ? ' selected' : '')} title={msg("m_bfaca8828655dcf0")} style={custom ? { '--custom': session.color } : undefined}>
        <Plus size={11} strokeWidth={3} aria-hidden="true" />
        <input type="color" aria-label={msg("m_bfaca8828655dcf0")} value={tabColor(session) || '#3b82f6'} onChange={(event) => onAppearance({ color: event.target.value })} />
      </label>
      <button type="button" className={'tw-swatch tw-swatch-none' + (!session.color ? ' selected' : '')} aria-label={msg("m_3eb16b4a91fabe2f")} title={msg("m_3eb16b4a91fabe2f")} onClick={() => onAppearance({ color: null })}><X size={11} /></button>
    </div>
    <hr />
    <small className="tw-menu-label">{msg("m_459a85c9febb1183")}</small>
    <div className="tw-icons">
      {TAB_ICONS.map((name) => <button type="button" key={name} className={'tw-icon-choice' + (icon === name ? ' selected' : '')} aria-pressed={icon === name} onClick={() => onAppearance({ icon: name })}><TabIcon name={name} size={18} /><span>{ICON_LABELS[name]}</span></button>)}
    </div>
    <hr />
    <button type="button" role="menuitem" className="tw-menu-item" onClick={() => { onClose(); onCloseTerminal(); }}><X size={15} />{msg("m_e78acbac1f924ff6")}</button>
  </div>;
}
function ThemePreview({ theme, font, fontSize }) {
  return <div className="tw-look-preview" style={{ background: theme.background, color: theme.foreground, fontFamily: font, fontSize: Math.min(fontSize, 18) }}>
    <div><span style={{ color: theme.green }}>{msg("m_49f71a1eee2b9b7e")}</span> <span style={{ color: theme.blue }}>{msg("m_9a881b9b9f238494")}</span>{msg("m_65755874016cd09a")}</div>
    <div><span style={{ color: theme.green }}>{msg("m_c6cc9b77fe3f9367")}</span>  <span style={{ color: theme.yellow }}>{msg("m_461e7b06c3e3ee36")}</span>  <span style={{ color: theme.red }}>{msg("m_9bc4a33dfe376ebc")}</span></div>
  </div>;
}
function LookDialog({ settings, call, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const commit = (patch) => { void saveTerminalPreferences(call, patch); };
  const current = themes[settings.theme]?.theme ?? themes['arkelab-dark'].theme;
  return <div className="tw-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={ref} tabIndex={-1} className="tw-modal" role="dialog" aria-modal="true" aria-label={msg("m_e29db463af371ef5")}>
      <header className="tw-modal-head">
        <h2>{msg("m_e29db463af371ef5")}</h2>
        <button type="button" className="tw-icon-button" aria-label={msg("m_7b31a9fc4816824b")} onClick={onClose}><X size={18} /></button>
      </header>
      <div className="tw-modal-body">
        <section>
          <small className="tw-section-label">{msg("m_d5df3708bc688543")}</small>
          <div className="tw-theme-grid">
            {Object.entries(themes).map(([id, entry]) => {
              const selected = settings.theme === id;
              return <button type="button" key={id} className={'tw-theme-card' + (selected ? ' selected' : '')} aria-label={entry.name} aria-pressed={selected} onClick={() => commit({ theme: id })}>
                <span className="tw-theme-sample" style={{ background: entry.theme.background, color: entry.theme.foreground }}>
                  <span>$ _</span>
                  <span className="tw-theme-dots">{['red', 'green', 'yellow', 'blue'].map((key) => <i key={key} style={{ background: entry.theme[key] }} />)}</span>
                </span>
                <span className="tw-theme-name">{entry.name}{selected && <Check size={15} />}</span>
              </button>;
            })}
          </div>
        </section>
        <section>
          <div className="tw-font-head">
            <small className="tw-section-label">{msg("m_5d0b017cd8762a5d")}</small>
            <div className="tw-stepper">
              <button type="button" aria-label={msg("m_2cc3b794c69499a1")} disabled={settings.fontSize <= 8} onClick={() => commit({ fontSize: settings.fontSize - 1 })}><Minus size={14} /></button>
              <span>{settings.fontSize}{msg("m_6ee2cc105a677431")}</span>
              <button type="button" aria-label={msg("m_f5e4fa945b0c5322")} disabled={settings.fontSize >= 32} onClick={() => commit({ fontSize: settings.fontSize + 1 })}><Plus size={14} /></button>
            </div>
          </div>
          <div className="tw-font-list">
            {platformFonts(fontPlatform(), settings.font).map((id) => [id, TERMINAL_FONTS[id]]).map(([id, entry]) => <button type="button" key={id} className={settings.font === id ? 'selected' : ''} aria-pressed={settings.font === id} style={{ fontFamily: entry.stack }} onClick={() => commit({ font: id })}>{entry.name}{settings.font === id && <Check size={15} />}</button>)}
          </div>
          <small className="tw-section-label">{msg("m_0fa5590881e5e771")}</small>
          <ThemePreview theme={current} font={fontStack(settings.font)} fontSize={settings.fontSize} />
          <label className="tw-toggle-card">
            <span>
              <strong>{msg("m_ae4fa5e82d218549")}</strong>
              <small>{msg("m_aa62927b92c6cd08")}</small>
            </span>
            <input type="checkbox" role="switch" checked={settings.fixContrast !== false} onChange={(event) => commit({ fixContrast: event.target.checked })} />
          </label>
          <small className="tw-section-label">{msg("m_a1ce000ed8ac33ee")}</small>
          <div className="tw-behaviour">
            <label><input type="checkbox" checked={settings.copyOnSelect} onChange={(event) => commit({ copyOnSelect: event.target.checked })} />{msg("m_5cfc740a7cbd37c8")}</label>
            <label><input type="checkbox" checked={settings.rightClickPastes} onChange={(event) => commit({ rightClickPastes: event.target.checked })} />{msg("m_710b55b9b231aec9")}</label>
            <label><input type="checkbox" checked={settings.warnMultilinePaste} onChange={(event) => commit({ warnMultilinePaste: event.target.checked })} />{msg("m_f0e7953e816923a5")}</label>
            {fontPlatform() === 'mac' && <label><input type="checkbox" checked={settings.macOptionIsMeta} onChange={(event) => commit({ macOptionIsMeta: event.target.checked })} />{msg("m_d7cb1a385d8eaec4")}</label>}
          </div>
        </section>
      </div>
      <footer className="tw-modal-foot">
        <button type="button" className="tw-link-button" onClick={() => commit(DEFAULT_LOOK)}><RotateCcw size={15} />{msg("m_5b8ed4467941c86b")}</button>
      </footer>
    </div>
  </div>;
}
function ProviderMenu({ anchor, canCreate, onPick, onClose }) {
  const ref = useRef(null);
  useDismiss(ref, onClose);
  return <div ref={ref} className="tw-menu tw-provider-menu" role="menu" aria-label={msg("m_0b6768b3df788a2a")} style={{ left: Math.min(anchor.x, window.innerWidth - 220), top: anchor.y }}>
    {PROVIDERS.map(([id, label]) => <button type="button" role="menuitem" key={id} className="tw-menu-item" disabled={!canCreate} onClick={() => { onClose(); onPick(id); }}><TabIcon name={id === 'shell' ? 'terminal' : id} />{label}</button>)}
  </div>;
}
function SplitView({ node, path, render, onRatio }) {
  const ref = useRef(null);
  if (node.type === 'leaf') return render(node.id);
  const drag = (event) => {
    event.preventDefault();
    const box = ref.current.getBoundingClientRect();
    const move = (moveEvent) => onRatio(path, node.dir === 'row' ? (moveEvent.clientX - box.left) / box.width : (moveEvent.clientY - box.top) / box.height);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('tw-resizing');
    };
    document.body.classList.add('tw-resizing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return <div ref={ref} className={'tw-split tw-split-' + node.dir}>
    <div className="tw-split-part" style={{ flexBasis: node.ratio * 100 + '%' }}><SplitView node={node.a} path={[...path, 'a']} render={render} onRatio={onRatio} /></div>
    <div className="tw-sash" role="separator" aria-orientation={node.dir === 'row' ? 'vertical' : 'horizontal'} aria-label={msg("m_db1e5d4f317761cb")} onPointerDown={drag} />
    <div className="tw-split-part" style={{ flexBasis: (1 - node.ratio) * 100 + '%' }}><SplitView node={node.b} path={[...path, 'b']} render={render} onRatio={onRatio} /></div>
  </div>;
}
export function TerminalWorkspace({ projectId, projectName = 'ArkeLab', company, sessions, activeSessionId, canCreate, starting, call, update, onNewTerminal, onActiveSession, onChanged, onOpenGit, onOpenBoard, onOpenAccounts, assistant, activity }) {
  const workspaceRef = useRef(null);
  useLayoutEffect(() => {
    const host = workspaceRef.current;
    if (!host) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = host.getBoundingClientRect().top + window.scrollY;
        host.style.setProperty('--tw-available-height', Math.max(220, window.innerHeight - top - 16) + 'px');
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host.parentElement);
    window.addEventListener('resize', measure);
    host.parentElement.addEventListener('toggle', measure, true);
    measure();
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener('resize', measure); host.parentElement?.removeEventListener('toggle', measure, true); };
  }, [projectId]);

  const ordered = orderSessions(sessions);
  const ids = ordered.map((session) => session.id);
  const byId = (id) => ordered.find((session) => session.id === id) || null;
  const settings = useTerminalSettings(call);
  const [view, setView] = useState('terminal');
  const [tree, setTree] = useState(() => readLayout(projectId));
  const [menu, setMenu] = useState(null);
  const [providerMenu, setProviderMenu] = useState(null);
  const [lookOpen, setLookOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [drag, setDrag] = useState(null);
  const [maximized, setMaximized] = useState(false);
  // PM, distribution, assistant and activity fold behind the arrow beside Workspace; remembered per computer.
  const [extrasOpen, setExtrasOpen] = useState(() => { try { return localStorage.getItem('arkelab.terminal.extras') === 'open'; } catch { return false; } });
  const toggleExtras = () => { const next = !extrasOpen; setExtrasOpen(next); try { localStorage.setItem('arkelab.terminal.extras', next ? 'open' : 'closed'); } catch {} };
  // On a narrow workspace the rarely used tools wait behind ⋯.
  const [moreTools, setMoreTools] = useState(false);
  const [distOpen, setDistOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchStatus, setSearchStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const searchRef = useRef(null);
  const pendingPlacement = useRef(null);
  const lastFocus = useRef(null);
  const known = useRef(new Set(ids));
  const shown = reconcileTree(tree, ids, activeSessionId);
  const visible = treeLeaves(shown);
  const active = byId(visible.includes(activeSessionId) ? activeSessionId : visible.includes(lastFocus.current) ? lastFocus.current : visible[0]);
  if (active) lastFocus.current = active.id;
  const latest = useRef({});
  latest.current = { ordered, ids, active, canCreate, query, shown };
  const commitTree = (next) => {
    setTree(next);
    writeLayout(projectId, next);
  };
  // New terminals land in the focused pane, or beside it when they came from a split command.
  useEffect(() => {
    const incoming = ids.filter((id) => !known.current.has(id));
    known.current = new Set(ids);
    if (!incoming.length) {
      if (JSON.stringify(shown) !== JSON.stringify(tree)) commitTree(shown);
      return;
    }
    let next = shown;
    for (const id of incoming) {
      if (treeLeaves(next).includes(id)) continue;
      const placement = pendingPlacement.current;
      pendingPlacement.current = null;
      const leaves = treeLeaves(next);
      const target = placement?.target && leaves.includes(placement.target) ? placement.target : leaves.includes(lastFocus.current) ? lastFocus.current : leaves[0];
      if (!next) next = leaf(id);
      else if (placement?.side) next = placeInTree(next, id, target, placement.side);
      else next = replaceLeaf(next, target, id);
    }
    commitTree(next);
  }, [ids.join('\n')]);
  const focus = (session) => {
    setView('terminal');
    if (!session) return;
    if (!treeLeaves(latest.current.shown).includes(session.id)) commitTree(replaceLeaf(latest.current.shown, latest.current.active?.id, session.id) || leaf(session.id));
    if (session.id !== activeSessionId) onActiveSession(session);
  };
  // Which agent the PM hands work to; stored on the project team so the PM reads it when dispatching.
  const setDistribution = async value => {
    const team = company?.projectTeams?.[projectId];
    if (!team || busy) return;
    setBusy(true);
    try {
      const plan = await call('company:plan', { kind: 'project-team', action: 'save', values: { ...team, distribution: value } });
      if (plan && await call('company:apply', { id: plan.id, hash: plan.hash })) await onChanged?.();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not save the dispatch setting.');
    } finally { setBusy(false); }
  };
  const openPm = async () => {
    const live = livePmSession(sessions, projectId);
    if (live) { focus(live); return; }
    const role = company?.roles?.find(item => item.id === 'project-manager');
    if (!role || !canCreate || busy) return;
    setBusy(true);
    try {
      const installed = await call('provider:detect');
      const preferred = role.preferredProvider || 'codex';
      const provider = [preferred, preferred === 'codex' ? 'claude' : 'codex'].find(id => installed?.some(item => item.id === id && item.installed));
      if (!provider) throw Error('Codex or Claude CLI is not installed for the PM');
      const session = await call('terminal:start', { projectId, provider, roleId: role.id });
      if (session) { await call('session:rename', { id: session.id, name: 'PM · ' + projectName }); await onChanged?.(); focus(session); }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not open the PM terminal.');
    } finally { setBusy(false); }
  };
  useEffect(() => {
    if (active && !activeSessionId) onActiveSession(active);
  }, [active?.id, activeSessionId]);
  useEffect(() => {
    if (view !== 'terminal' || !active || !isLive(active)) return undefined;
    const frame = requestAnimationFrame(() => terminalCache.focus(active.id));
    return () => cancelAnimationFrame(frame);
  }, [active?.id, view]);
  useEffect(() => {
    setNotice('');
    setSearchOpen(false);
    setSearchStatus('');
  }, [active?.id]);
  useEffect(() => {
    const onSearch = (event) => {
      if (event.detail !== latest.current.active?.id) return;
      setSearchOpen(true);
      requestAnimationFrame(() => searchRef.current?.focus());
    };
    const onResults = (event) => {
      if (event.detail?.id !== latest.current.active?.id) return;
      setSearchStatus(formatSearchStatus(event.detail.event, latest.current.query));
    };
    window.addEventListener('arke:terminal-search', onSearch);
    window.addEventListener('arke:terminal-search-results', onResults);
    return () => {
      window.removeEventListener('arke:terminal-search', onSearch);
      window.removeEventListener('arke:terminal-search-results', onResults);
    };
  }, []);
  const appearance = (session, patch) => update('session:appearance', { id: session.id, ...patch });
  const reorder = (next) => update('session:order', { ids: next });
  const rename = (session, value) => {
    setEditing(null);
    const name = value.trim();
    if (name && name !== tabTitle(session)) update('session:rename', { id: session.id, name });
  };
  const create = async (provider = 'shell', side = null, target = latest.current.active?.id) => {
    if (!latest.current.canCreate) return null;
    pendingPlacement.current = side ? { side, target } : null;
    const created = await onNewTerminal(provider);
    if (created) setView('terminal');
    else pendingPlacement.current = null;
    return created;
  };
  const split = (session, side) => {
    const current = latest.current;
    const leaves = treeLeaves(current.shown);
    if (!leaves.includes(session.id)) {
      commitTree(placeInTree(current.shown, session.id, current.active?.id, side));
      onActiveSession(session);
      return;
    }
    // Splitting a visible terminal opens the next hidden tab beside it, or a new shell when every tab is shown.
    const hidden = current.ordered.find((item) => !leaves.includes(item.id));
    if (hidden) {
      commitTree(placeInTree(current.shown, hidden.id, session.id, side));
      onActiveSession(hidden);
      return;
    }
    onActiveSession(session);
    void create('shell', side, session.id);
  };
  const close = async (session) => {
    if (!session || busy) return;
    const next = neighbourAfterClose(latest.current.ids, session.id);
    const remaining = removeLeaf(latest.current.shown, session.id);
    setBusy(true);
    try {
      if (session.pinned) await call('session:appearance', { id: session.id, pinned: false });
      if (isLive(session)) await call('terminal:stop', { id: session.id });
      const stillShown = treeLeaves(remaining);
      const nextSession = latest.current.ordered.find((item) => item.id === (stillShown[0] || next));
      commitTree(remaining || (nextSession ? leaf(nextSession.id) : null));
      onActiveSession(nextSession || null);
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const unsplit = (session) => {
    const remaining = removeLeaf(latest.current.shown, session.id);
    if (!remaining) return;
    commitTree(remaining);
    if (latest.current.active?.id === session.id) onActiveSession(byId(treeLeaves(remaining)[0]));
  };
  const restart = async (session) => {
    if (!session || busy) return;
    setBusy(true);
    try {
      if (isLive(session)) {
        const exited = waitForExit(session.id);
        await call('terminal:stop', { id: session.id });
        await exited;
      }
      pendingPlacement.current = null;
      const created = await onNewTerminal(session.provider);
      if (!created) return;
      known.current.add(created.id);
      if (session.name) await call('session:rename', { id: created.id, name: session.name });
      await call('session:appearance', { id: created.id, ...(session.color ? { color: session.color } : {}), ...(session.icon ? { icon: session.icon } : {}), ...(session.pinned ? { pinned: true } : {}) });
      if (session.pinned) await call('session:appearance', { id: session.id, pinned: false });
      commitTree(replaceLeaf(latest.current.shown, session.id, created.id) || leaf(created.id));
      await update('session:order', { ids: replaceId(latest.current.ids, session.id, created.id) });
      onActiveSession(created);
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const runtime = () => (active ? terminalRuntime(active.id) : null);
  const fontSize = (delta) => {
    const value = Math.max(8, Math.min(32, (settings.fontSize || 14) + delta));
    if (value !== settings.fontSize) void saveTerminalPreferences(call, { fontSize: value });
  };
  const attachment = async (image) => {
    if (!active) return;
    const result = await call('terminal:attachment-copy', { id: active.id, image });
    if (result) setNotice(image ? result.name + ' image copied to the clipboard. Paste it in the terminal.' : result.name + ' path copied to the clipboard. Add it to the CLI input yourself.');
  };
  const find = (direction) => {
    const handle = runtime();
    if (!handle || !query.trim()) return;
    if (direction === 'previous') handle.findPrevious(query);
    else handle.findNext(query);
  };
  useEffect(() => {
    const onKey = (event) => {
      if (!isShortcutTargetAllowed(event)) return;
      const action = terminalShortcut(event);
      if (!action) return;
      const current = latest.current;
      event.preventDefault();
      event.stopPropagation();
      if (action === 'new') { create('shell'); return; }
      if (action === 'split-right' || action === 'split-down') { create('shell', action === 'split-right' ? 'right' : 'bottom'); return; }
      if (action === 'close') { close(current.active); return; }
      if (action === 'cycle-next' || action === 'cycle-previous') {
        if (!current.ids.length) return;
        const index = current.ids.indexOf(current.active?.id);
        const step = action === 'cycle-next' ? 1 : -1;
        focus(current.ordered[(index + step + current.ids.length) % current.ids.length]);
        return;
      }
      if (action?.type === 'jump' && current.ordered[action.index]) focus(current.ordered[action.index]);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  const openMenu = (event, session) => {
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    setMenu({ id: session.id, x: event.type === 'contextmenu' ? event.clientX : box.left, y: event.type === 'contextmenu' ? event.clientY : box.bottom + 4 });
  };
  const dropOnPane = (event, targetId) => {
    event.preventDefault();
    const zone = drag?.zone;
    if (drag?.id && zone && drag.id !== targetId) {
      commitTree(placeInTree(shown, drag.id, targetId, zone.side));
      const session = byId(drag.id);
      if (session) onActiveSession(session);
    }
    setDrag(null);
  };
  const menuSession = menu && byId(menu.id);
  const live = active && isLive(active);
  const usageId = view === 'terminal' && live ? active.id : null;
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    if (!usageId) return;
    let mounted = true;
    let fetching = false;
    const refresh = async () => {
      if (document.hidden || fetching) return;
      fetching = true;
      try {
        const value = await call('terminal:usage', { id: usageId }, true);
        if (mounted) setUsage({ id: usageId, value });
      } finally {
        fetching = false;
      }
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      mounted = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [usageId]);
  const tokens = usage?.id === usageId ? usage.value : null;
  const tokenNumber = value => value.toLocaleString('en-US');
  const agent = active && ['codex', 'claude', 'opencode'].includes(active.provider);
  const resumable = active && ['codex', 'claude', 'gemini'].includes(active.provider);
  const resume = active?.autoContinue;
  const cap = resume?.enabled ? resume.tokenCap : null;
  const budgetLevel = cap && tokens ? (tokens.total >= cap ? 'reached' : tokens.total >= cap * 0.8 ? 'near' : null) : null;
  const [skillRetry, setSkillRetry] = useState(null);
  const retrySkills = async () => {
    if (skillRetry) return;
    setSkillRetry(active.id);
    try {
      const status = await call('terminal:retry-skills', { id: active.id });
      if (status) await onChanged?.();
    } finally {
      setSkillRetry(null);
    }
  };

  const splitView = visible.length > 1;
  const renderPane = (id) => {
    const session = byId(id);
    if (!session) return null;
    const focused = session.id === active?.id;
    const zone = drag?.zone?.target === id ? drag.zone.side : null;
    return <div
      key={id}
      className={'tw-pane' + (focused && splitView ? ' focused' : '')}
      data-session-id={id}
      onMouseDownCapture={() => { if (!focused) onActiveSession(session); }}
      onDragOver={(event) => {
        if (!drag?.id) return;
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        const side = drag.id === id ? null : dropZone(event.clientX - box.left, event.clientY - box.top, box.width, box.height);
        if (drag.zone?.target !== id || drag.zone?.side !== side) setDrag({ id: drag.id, zone: side ? { target: id, side } : null });
      }}
      onDrop={(event) => dropOnPane(event, id)}
    >
      {splitView && <div className="tw-pane-head">
        <TabIcon name={tabIcon(session)} size={13} />
        <span style={tabColor(session) ? { color: tabColor(session) } : undefined}>{tabTitle(session)}</span>
        <button type="button" className="tw-tab-action" aria-label={msg("m_8312738e4f2f80fa") + tabTitle(session)} title={msg("m_654a9bc9827eaa87")} onClick={() => unsplit(session)}><X size={12} /></button>
      </div>}
      <div className="tw-pane-body">
        {isLive(session)
          ? <CachedTerminalPane key={session.id} session={session} call={call} appearance="workspace" autoFocus={focused} />
          : <div className="tw-empty">
            <TabIcon name={tabIcon(session)} size={28} />
            <h2>{tabTitle(session)}{msg("m_15ec28c09d9120b2")}</h2>
            <p>{session.pinned ? msg("m_a3f8d21c43070ccb") : msg("m_2a805a5cb465eae8")}</p>
            <div className="tw-empty-actions">
              <button type="button" className="primary" disabled={busy || starting || !canCreate} onClick={() => restart(session)}><RotateCcw size={14} />{msg("m_9d563ef97beb2435")}</button>
              <button type="button" disabled={busy} onClick={() => close(session)}>{msg("m_cb4e0573de15c008")}</button>
            </div>
          </div>}
      </div>
      {zone && <div className={'tw-drop-zone tw-drop-' + zone} aria-hidden="true" />}
    </div>;
  };
  return <section ref={workspaceRef} className={'terminal-workspace' + (maximized ? ' is-max' : '') + (drag ? ' is-dragging' : '')} data-view={view}>
    <header className="tw-tabs" role="tablist" aria-label={msg("m_5321550f56c9a3c4")}>
      <button type="button" role="tab" aria-selected={view === 'synapse'} aria-label={msg("m_338fa3cf2b6178d7")} title={msg("m_393b64ad255853c4")} className={'tw-label tw-workspace-launch' + (view === 'synapse' ? ' active' : '')} onClick={() => setView(view === 'synapse' ? 'terminal' : 'synapse')}><Network size={14} />{msg("m_5321550f56c9a3c4")}</button>
      <button type="button" className="tw-tab tw-tab-plain" disabled={busy || !company?.projectTeams?.[projectId]?.roleIds?.includes('project-manager')} onClick={openPm} title={msg("m_564b5083d1c3766d")}><BotMessageSquare size={15}/>{msg("m_c43a114bd0b1a5ff")}</button>
      <button type="button" className="tw-icon-button tw-extras-toggle" aria-expanded={extrasOpen} aria-label={extrasOpen ? msg("m_d41eebde4ae390de") : msg("m_94ec1d988fcdec33")} title={extrasOpen ? msg("m_09de32e78e2fc47e") : msg("m_410cf93835b6dba1")} onClick={toggleExtras}>{extrasOpen ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}</button>
      {assistant && (extrasOpen || view === 'assistant') && <button type="button" role="tab" aria-selected={view === 'assistant'} className={'tw-tab tw-tab-plain' + (view === 'assistant' ? ' active' : '')} onClick={() => setView('assistant')}><MessageSquare size={15} strokeWidth={1.8} />{msg("m_7a357d36fedb30b3")}</button>}
      {activity && (extrasOpen || view === 'activity') && <button type="button" role="tab" aria-selected={view === 'activity'} className={'tw-tab tw-tab-plain' + (view === 'activity' ? ' active' : '')} onClick={() => setView('activity')}><Activity size={15} strokeWidth={1.8} />{msg("m_028de728f7023728")}</button>}
      <div className="tw-terminal-tabs">
        {ordered.map((session) => {
          const selected = view === 'terminal' && session.id === active?.id;
          const inView = view === 'terminal' && visible.includes(session.id);
          const title = tabTitle(session);
          return <div
            key={session.id}
            role="tab"
            aria-selected={selected}
            tabIndex={0}
            draggable={editing !== session.id}
            data-session-id={session.id}
            className={'tw-tab terminal-tab' + (selected ? ' active' : '') + (inView && !selected ? ' in-view' : '') + (tabColor(session) ? ' has-color' : '') + (session.pinned ? ' is-pinned' : '') + (isLive(session) ? '' : ' is-closed') + (drag?.over === session.id ? ' drop-' + drag.side : '')}
            style={tabColor(session) ? { '--tab-color': tabColor(session) } : undefined}
            title={title + ' · ' + (session.sourcePath || '') + (isLive(session) ? '' : msg("m_7aa9e350adfbebd2")) + msg("m_f5eb5fdc54d70a0b")}
            onClick={() => focus(session)}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focus(session); } if (event.key === 'F2') setEditing(session.id); if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event, session); }}
            onDoubleClick={(event) => { event.preventDefault(); setEditing(session.id); }}
            onContextMenu={(event) => openMenu(event, session)}
            onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', session.id); setDrag({ id: session.id }); if (view !== 'terminal') setView('terminal'); }}
            onDragOver={(event) => {
              if (!drag || drag.id === session.id) return;
              event.preventDefault();
              const box = event.currentTarget.getBoundingClientRect();
              const side = event.clientX > box.left + box.width / 2 ? 'after' : 'before';
              if (drag.over !== session.id || drag.side !== side || drag.zone) setDrag({ id: drag.id, over: session.id, side });
            }}
            onDragLeave={(event) => { if (drag?.over === session.id && !event.currentTarget.contains(event.relatedTarget)) setDrag({ id: drag.id }); }}
            onDrop={(event) => { event.preventDefault(); if (drag?.over) reorder(moveId(ids, drag.id, drag.over, drag.side === 'after')); setDrag(null); }}
            onDragEnd={() => setDrag(null)}
          >
            <TabIcon name={tabIcon(session)} />
            {editing === session.id
              ? <input className="tw-tab-input" aria-label={msg("m_2c15a7ad2d619bf2")} defaultValue={title} maxLength={80} autoFocus onFocus={(event) => event.target.select()} onClick={(event) => event.stopPropagation()} onBlur={(event) => rename(session, event.target.value)} onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter') { event.preventDefault(); rename(session, event.currentTarget.value); }
                if (event.key === 'Escape') { event.preventDefault(); setEditing(null); }
              }} />
              : <span className="tw-tab-title terminal-tab-title">{title}</span>}
            {session.pinned && <button type="button" className="tw-tab-action tw-pin" aria-label={msg("m_952c93deb51925d5")} title={msg("m_952c93deb51925d5")} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); appearance(session, { pinned: false }); }}><PinOff size={13} /></button>}
            <button type="button" className="tw-tab-action tw-close" aria-label={msg("m_66af16d240fbd8ec") + title} title={msg("m_e78acbac1f924ff6")} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); close(session); }}><X size={13} /></button>
          </div>;
        })}
        <button type="button" className="tw-new" aria-label={msg("m_0b6768b3df788a2a")} title={msg("m_11d42dbe709b6508") + layoutShortcutLabel('new') + ')'} disabled={!canCreate} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setProviderMenu({ x: box.left, y: box.bottom + 4 }); }}><Plus size={15} /></button>
      </div>
      <div className="tw-window-actions">
        <button type="button" className="tw-icon-button" aria-label={msg("m_e29db463af371ef5")} title={msg("m_e29db463af371ef5")} aria-expanded={lookOpen} onClick={() => setLookOpen(true)}><Palette size={16} /></button>
        <button type="button" className="tw-icon-button" aria-label={maximized ? msg("m_9c534af8cb741089") : msg("m_32586da790c4cce2")} title={maximized ? msg("m_9c534af8cb741089") : msg("m_32586da790c4cce2")} onClick={() => setMaximized(!maximized)}>{maximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        {maximized && <button type="button" className="tw-icon-button" aria-label={msg("m_add5ccaf834215ff")} title={msg("m_add5ccaf834215ff")} onClick={() => setMaximized(false)}><X size={16} /></button>}
      </div>
    </header>
    {view === 'terminal' && active && <div className="tw-toolbar">
      <span className="tw-location" title={active.sourcePath}>{shellLabel(active)} · {active.sourcePath}{!live && <em>{msg("m_7aa9e350adfbebd2")}</em>}</span>
      {usageId && (tokens || active.provider !== 'shell') && <small className="tw-notice tw-budget" data-budget={budgetLevel} title={tokens
        ? msg("m_0da0bb7f1ecf0200", { value0: (tokenNumber(tokens.input)), value1: (tokenNumber(tokens.cached)), value2: (tokenNumber(tokens.write)), value3: (tokenNumber(tokens.output)) })
        : undefined}>{tokens && cap ? msg("m_b1891c3432493464", { value0: (tokenNumber(tokens.total)), value1: (tokenNumber(cap)) })
          : tokens ? msg("m_d37c3f1f04de70fd", { value0: (tokenNumber(tokens.total)) }) : msg("m_54865e0c60f22d3d")}</small>}
      <div className={'tw-tools' + (moreTools ? ' show-all' : '')}>
        {active.roleId === 'project-manager' && company?.projectTeams?.[projectId] && <div className="tw-dist" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDistOpen(false); }}>
          <button type="button" className={'tw-icon-button' + (distOpen ? ' active' : '')} aria-haspopup="menu" aria-expanded={distOpen} aria-label={msg("m_74354d437852338c")} title={msg("m_80ae7cadb090baa4")} disabled={busy} onClick={() => setDistOpen(!distOpen)}><Shuffle size={15} /></button>
          {distOpen && <div className="tw-dist-menu" role="menu">{[['auto', msg("m_c893ff77d1396642")], ['codex', msg("m_c69d7ca8fd5cd389")], ['claude', msg("m_a011d0a06d672a42")], ['balanced', msg("m_348e4b5dc02e11cd")]].map(([value, label]) => <button key={value} type="button" role="menuitemradio" aria-checked={(company.projectTeams[projectId].distribution || 'auto') === value} onClick={() => { setDistOpen(false); void setDistribution(value); }}>{label}</button>)}</div>}
        </div>}
        <button type="button" className="tw-icon-button" aria-label={msg("m_ca0be8acfad9ea64")} title={msg("m_ca0be8acfad9ea64")} aria-pressed={searchOpen} disabled={!live} onClick={() => { setSearchOpen(!searchOpen); requestAnimationFrame(() => searchRef.current?.focus()); }}><Search size={15} /></button>
        {resumable && <button type="button" className={'tw-icon-button' + (resume?.enabled ? ' active' : '')} aria-label={msg("m_d88e8a5321b42fe1")} aria-pressed={!!resume?.enabled} title={resume?.enabled ? msg("m_b861e3bc5c56296b") + (resume.reason ? ' · ' + resume.reason : '') : msg("m_9d8492d823df2e72")} disabled={!live} onClick={() => update('terminal:auto-continue', { id: active.id, enabled: !resume?.enabled })}><TimerReset size={15} /></button>}
        {agent && <button type="button" className="tw-icon-button" aria-label={msg("m_23f0acf720168c7f")} title={msg("m_05186dbfe5b9bccb")} disabled={!live} onClick={() => attachment(false)}><Paperclip size={15} /></button>}
        {agent && <button type="button" className="tw-icon-button" aria-label={msg("m_a029bfc40ef9a330")} title={msg("m_4daf72db261b5d58")} disabled={!live} onClick={() => attachment(true)}><Image size={15} /></button>}
        <span className="tw-divider" />
        <button type="button" className="tw-icon-button" aria-label={msg("m_4d2910db483a5966")} title={msg("m_2f082875a15180be") + layoutShortcutLabel('split-right') + ')'} onClick={() => split(active, 'right')}><Columns2 size={15} /></button>
        <button type="button" className="tw-icon-button" aria-label={msg("m_c8b09738ad6e7e08")} title={msg("m_422afc04a5a94d3d") + layoutShortcutLabel('split-down') + ')'} onClick={() => split(active, 'bottom')}><Rows2 size={15} /></button>
        <span className="tw-divider tw-optional" />
        <button type="button" className="tw-icon-button tw-optional" aria-label={msg("m_a8bcca42d9ce52ed")} title={msg("m_bae64a29947a248e")} disabled={!live} onClick={() => runtime()?.copySelection()}><Copy size={15} /></button>
        <button type="button" className="tw-icon-button tw-optional" aria-label={msg("m_172b43747c762195")} title={msg("m_075f1edaa3c64c7e")} disabled={!live} onClick={() => { void runtime()?.paste(); terminalCache.focus(active.id); }}><ClipboardPaste size={15} /></button>
        <span className="tw-divider tw-optional" />
        <button type="button" className="tw-icon-button tw-optional" aria-label={msg("m_2cc3b794c69499a1")} title={msg("m_e7684051ce0446e4") + settings.fontSize + ')'} disabled={settings.fontSize <= 8} onClick={() => fontSize(-1)}><Minus size={15} /></button>
        <button type="button" className="tw-icon-button tw-optional" aria-label={msg("m_f5e4fa945b0c5322")} title={msg("m_9bda158e17ee58aa") + settings.fontSize + ')'} disabled={settings.fontSize >= 32} onClick={() => fontSize(1)}><Plus size={15} /></button>
        <span className="tw-divider" />
        <button type="button" className="tw-icon-button" aria-label={msg("m_24faa015556161b1")} title={msg("m_6157f72aeb477912")} disabled={!live} onClick={() => { call('terminal:write', { id: active.id, data: '\x03' }); terminalCache.focus(active.id); }}><Square size={14} fill="currentColor" /></button>
        <button type="button" className="tw-icon-button" aria-label={msg("m_e306951c12fec8b7")} title={msg("m_44567779fa33cd29")} disabled={!live} onClick={() => runtime()?.clear()}><Eraser size={15} /></button>
        <button type="button" className="tw-icon-button" aria-label={msg("m_9d563ef97beb2435")} title={msg("m_2951d482e1bbe41b")} disabled={busy || starting} onClick={() => restart(active)}><RotateCcw size={15} /></button>
        <button type="button" className="tw-icon-button tw-more" aria-label={msg("m_3a9860e4bba743f0")} title={msg("m_843122708472edef")} aria-expanded={moreTools} onClick={() => setMoreTools(!moreTools)}><Ellipsis size={15} /></button>
      </div>
    </div>}
    {view === 'terminal' && (budgetLevel || notice || active?.skillWarning) && <div className="tw-statusbar">
      {budgetLevel === 'reached' && <small role="status" className="tw-budget" data-budget="reached">{msg("m_46e3ad90da499a6b")}</small>}
      {budgetLevel === 'near' && <small role="status" className="tw-budget" data-budget="near">{msg("m_bff1de28fbc5d264")}</small>}
      {notice && <small className="tw-notice" role="status">{notice}</small>}
      {active?.skillWarning && <div className="tw-skill-status">
        <small className="tw-notice" role="status" title={(active.skillFailures || []).map(item => [item.id, item.reason].filter(Boolean).join(' · ')).join('\n') || undefined}>{active.skillWarning}</small>
        {live && <button type="button" disabled={!!skillRetry} onClick={retrySkills}>{msg("m_e4bd06951305f8c6")}</button>}
      </div>}
    </div>}
    {view === 'terminal' && searchOpen && live && <form className="tw-search" onSubmit={(event) => { event.preventDefault(); find('next'); }}>
      <Search size={14} aria-hidden="true" />
      <input ref={searchRef} aria-label={msg("m_ca0be8acfad9ea64")} placeholder={msg("m_ca0be8acfad9ea64")} value={query} onChange={(event) => { setQuery(event.target.value); if (!event.target.value) { runtime()?.clearSearch(); setSearchStatus(''); } }} onKeyDown={(event) => { if (event.key === 'Escape') { setSearchOpen(false); runtime()?.clearSearch(); terminalCache.focus(active.id); } if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); find('previous'); } }} />
      <button type="button" onClick={() => find('previous')}>{msg("m_f1d48e85474ecc17")}</button>
      <button type="submit">{msg("m_ffe6922f532926b6")}</button>
      {searchStatus && <small aria-live="polite">{searchStatus}</small>}
      <button type="button" className="tw-icon-button" aria-label={msg("m_4312207c95e1e1c1")} onClick={() => { setSearchOpen(false); runtime()?.clearSearch(); }}><X size={14} /></button>
    </form>}
    <div className="tw-body">
      {view === 'synapse' && <React.Suspense fallback={<div className="tw-empty"><Hexagon size={28} /><p>{msg("m_b592b25b42cdbab0")}</p></div>}><SynapseWorkspace projectId={projectId} projectName={projectName} company={company} call={call} update={update} canCreate={canCreate} sessions={sessions} onNewTerminal={onNewTerminal} onActiveSession={onActiveSession} onChanged={onChanged} onOpenGit={onOpenGit} onOpenBoard={onOpenBoard} onOpenAccounts={onOpenAccounts} onOpenTerminal={() => setView('terminal')} /></React.Suspense>}
      {view === 'assistant' && <div className="tw-side-view">{assistant}</div>}
      {view === 'activity' && <div className="tw-side-view">{activity}</div>}
      {view === 'terminal' && shown && <SplitView node={shown} path={[]} render={renderPane} onRatio={(path, ratio) => commitTree(setTreeRatio(latest.current.shown, path, ratio))} />}
      {view === 'terminal' && !shown && <div className="tw-empty terminal-watermark">
        <SquareTerminal size={30} strokeWidth={1.6} />
        <h2>{msg("m_14d055ee519274f1")}</h2>
        <p>{msg("m_a6419cb023b924df")}</p>
        <div className="tw-empty-actions">
          {PROVIDERS.map(([id, label]) => <button type="button" key={id} disabled={!canCreate} onClick={() => create(id)}><TabIcon name={id === 'shell' ? 'terminal' : id} />{label}</button>)}
        </div>
        <small>{msg("m_4b7c6d7c621b4d84")}</small>
      </div>}
    </div>
    {menuSession && <TabMenu menu={menu} session={menuSession} onClose={() => setMenu(null)} onRename={() => setEditing(menuSession.id)} onAppearance={(patch) => appearance(menuSession, patch)} onSplit={(side) => split(menuSession, side)} onCloseTerminal={() => close(menuSession)} />}
    {providerMenu && <ProviderMenu anchor={providerMenu} canCreate={canCreate} onPick={(provider) => create(provider)} onClose={() => setProviderMenu(null)} />}
    {lookOpen && <LookDialog settings={settings} call={call} onClose={() => setLookOpen(false)} />}
  </section>;
}
