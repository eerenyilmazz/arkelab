import { msg } from './i18n.mjs';
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Code2, ExternalLink, Info, RefreshCw } from "lucide-react";
import { brandIcons } from "./brand-icons.mjs";
import { usageCost } from "./usage-cost.mjs";
import "./ai-accounts.css";

// Sources are cheap to re-check (unchanged files are not re-read), so the panel follows them closely.
const pollMs = 5000;
const activityPollMs = 15000;
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
// Tools without a simple-icons mark: OpenAI and Microsoft keep theirs out of the set.
const fallbackBrands = {
  codex: { hex: "#f4f4f4", tile: "#0d0d0d", glyph: ">_" },
  vscode: { hex: "#3ea6ff", tile: "#0b2a42", icon: Code2 },
};
const toolNames = { claude: "Claude Code", codex: "Codex CLI", gemini: "Gemini CLI", opencode: "OpenCode", "cursor-agent": "Cursor Agent" };

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
function span(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), mins = minutes % 60;
  if (days) return days + "g " + hours + "sa";
  if (hours) return hours + "sa " + mins + "dk";
  return mins + "dk";
}
function countdown(ms) {
  if (ms >= 3600000) return span(ms);
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
const ago = (at, now) => (!at ? "" : now - Date.parse(at) < 60000 ? "just now" : span(now - Date.parse(at)) + " ago");
const day = (value) => new Date(value).toLocaleDateString("en-US", { day: "numeric", month: "short" });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const usd = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 2 : 0 }).format(n);
const dayKey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

function CountUp({ value, format = (n) => n }) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reducedMotion()) return setShown(value);
    const start = performance.now(), base = from.current;
    let frame;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / 700);
      setShown(base + (value - base) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return format(shown);
}
// Flashes once when a value changes after the first render, so live updates are noticed.
function useFlash(value) {
  const [flash, setFlash] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setFlash(true);
    const timer = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(timer);
  }, [value]);
  return flash;
}

const isDarkHex = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16) < 120;
function BrandTile({ id, size = 30 }) {
  const brand = brandIcons[id];
  const fallback = fallbackBrands[id];
  const style = { width: size, height: size };
  if (brand) {
    // Black marks (Cursor, OpenCode, JetBrains…) would vanish on the dark tile, so they render white.
    const dark = isDarkHex(brand.hex);
    const color = dark ? "#f4f4f4" : brand.hex;
    return (
      <span className="ai-tile" style={{ ...style, "--brand": color, background: dark ? "#141414" : "color-mix(in srgb, " + brand.hex + " 16%, #161615)" }} title={brand.title}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={brand.path} fill={color} />
        </svg>
      </span>
    );
  }
  const Icon = fallback?.icon;
  return (
    <span className="ai-tile" style={{ ...style, "--brand": fallback?.hex || "#d6a584", background: fallback?.tile || "#2e2620" }}>
      {Icon ? <Icon size={15} color={fallback.hex} /> : <b style={{ color: fallback?.hex || "#d6a584" }}>{fallback?.glyph || msg("m_11fb682be0a0233d")}</b>}
    </span>
  );
}
const brandColor = (id) => {
  const brand = brandIcons[id];
  if (!brand) return fallbackBrands[id]?.hex || "#d6a584";
  return isDarkHex(brand.hex) ? "#e9e7e1" : brand.hex;
};

function Spark({ values }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(100, ...values), min = Math.min(...values, 0);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 60},${16 - ((v - min) / (max - min || 1)) * 14}`).join(" ");
  return (
    <svg className="ai-spark" viewBox="0 0 60 18" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}

function LimitBar({ limit, now }) {
  const reset = limit.resetsAt ? Date.parse(limit.resetsAt) : null;
  const elapsed = reset !== null && reset <= now;
  const used = elapsed ? 0 : Math.max(0, Math.min(100, limit.usedPercent));
  const left = 100 - used;
  const flash = useFlash(limit.usedPercent);
  const runsOut = !elapsed && limit.runsOutAt ? Date.parse(limit.runsOutAt) : null;
  const tone = elapsed ? "fresh" : used >= 90 || (runsOut && runsOut - now < 3600000) ? "bad" : used >= 70 || runsOut ? "warn" : undefined;
  return (
    <div className="ai-bar" data-tone={tone} data-flash={flash || undefined} title={limit.label + " · %" + used + msg("m_0f3c101fcf68bded")}>
      <span className="ai-bar-label">{limit.label}</span>
      <Spark values={limit.trend} />
      <span className="ai-bar-value">
        %<CountUp value={left} format={Math.round} />
      </span>
      <div className="ai-bar-track">
        <i style={{ width: left + "%" }} />
      </div>
      <span className="ai-bar-reset">
        {elapsed ? msg("m_cb0f3699b7820cc1") : reset !== null ? "↻ " + countdown(reset - now) : ""}
        {!elapsed && limit.perHour > 0 && <b>{" · +%" + limit.perHour + msg("m_ad6f81d651b70fb3")}</b>}
        {runsOut && <b className="ai-runs-out">{msg("m_d1c3a51e36dc3b56") + countdown(Math.max(0, runsOut - now)) + msg("m_6eaff3df50d095e0")}</b>}
      </span>
    </div>
  );
}

function ToolRow({ tool, now, call, index, onLive }) {
  const end = tool.period?.endsAt ? Date.parse(tool.period.endsAt) : null;
  const daysLeft = end !== null ? Math.ceil((end - now) / 86400000) : null;
  const notes = [...tool.notes, ...(tool.live?.error ? [tool.live.error] : [])];
  const facts = [
    tool.plan?.price ? "≈ $" + tool.plan.price + "/ay" : tool.plan?.price === 0 && tool.plan.label !== "Free" ? "Free" : null,
    tool.plan?.status,
    tool.period?.startedAt ? "started " + day(tool.period.startedAt) : null,
    end !== null ? (tool.period.endsLabel || "renewal") + " " + day(tool.period.endsAt) : null,
    tool.credits ? (tool.credits.unlimited ? "unlimited credit" : "credit " + (tool.credits.balance ?? "?")) : null,
  ].filter(Boolean);
  return (
    <article className="ai-row" style={{ "--brand": brandColor(tool.id), animationDelay: index * 50 + "ms" }}>
      <header>
        <BrandTile id={tool.id} />
        <div className="ai-name">
          <strong>{tool.name}</strong>
          <small>{[tool.plan?.label || "plan unknown", tool.version ? "v" + tool.version : null].filter(Boolean).join(" · ")}</small>
        </div>
        {daysLeft !== null && <em className="ai-days" data-tone={daysLeft <= 0 ? "bad" : daysLeft <= 3 ? "warn" : undefined}>{daysLeft > 0 ? daysLeft + msg("m_5dfbedd40bfbf5f8") : msg("m_5b1c55fe63f81561")}</em>}
        {tool.live && (
          <label className="ai-live-toggle" title={msg("m_91cb4311da085e0c")}>
            <input type="checkbox" checked={tool.live.enabled} onChange={(e) => onLive(e.target.checked)} />{msg("m_a352f94fef75c391")}</label>
        )}
        {notes.length > 0 && (
          <span className="ai-info" tabIndex={0} title={notes.join("\n")} aria-label={notes.join(" ")}>
            <Info size={13} />
          </span>
        )}
        {tool.dashboard && (
          <button type="button" className="ai-open" aria-label={tool.name + msg("m_2a6f0350c08c8756")} title={msg("m_1c30809cfdecd19d")} onClick={() => call("ai:dashboard", { id: tool.id === "cursor-agent" ? "cursor" : tool.id })}>
            <ExternalLink size={13} />
          </button>
        )}
      </header>
      {facts.length > 0 && <p className="ai-facts">{facts.join(" · ")}</p>}
      {tool.limits.length > 0 && (
        <div className="ai-bars">
          {tool.limits.map((limit) => (
            <LimitBar key={limit.id} limit={limit} now={now} />
          ))}
        </div>
      )}
      {tool.freshness?.at && (
        <small className="ai-source" data-kept={tool.freshness.kept || undefined}>
          {tool.freshness.source + " · " + ago(tool.freshness.at, now) + (tool.freshness.kept ? msg("m_b4b45b03528dc7b7") : "")}
        </small>
      )}
    </article>
  );
}

// Token buckets → rows the verified price table understands (Codex counts cache inside input).
function costOf(tool, model, b) {
  const row =
    tool === "codex"
      ? { quality: "measured", provider: "codex", model, input: b.input + b.cached + b.write, output: b.output, cachedInput: b.cached, cacheWriteInput: b.write }
      : { quality: "measured", provider: tool, model, input: b.input, output: b.output, cachedInput: b.cached, cacheWriteInput: b.write };
  return usageCost(row);
}
function summarize(activity, fromKey) {
  const byDay = {}, byModel = {}, byProject = {}, byTool = {}, byTask = {};
  let min = 0, max = 0, unpriced = 0, tokens = 0, turns = 0;
  for (const [key, b] of Object.entries(activity?.index?.buckets || {})) {
    const [date, tool, model, project] = key.split("|");
    if (date < fromKey) continue;
    const total = b.input + b.cached + b.write + b.output;
    const cost = costOf(tool, model, b);
    tokens += total;
    turns += b.turns;
    if (cost.known) {
      min += cost.min;
      max += cost.max;
    } else unpriced += total;
    const d = (byDay[date] ||= {});
    d[tool] = (d[tool] || 0) + total;
    const m = (byModel[tool + "|" + model] ||= { tool, model, tokens: 0, turns: 0, cost: cost.known ? 0 : null });
    m.tokens += total;
    m.turns += b.turns;
    if (cost.known && m.cost !== null) m.cost += (cost.min + cost.max) / 2;
    const p = (byProject[project || "—"] ||= { project: project || "—", tokens: 0, tools: {} });
    p.tokens += total;
    p.tools[tool] = (p.tools[tool] || 0) + total;
    byTool[tool] = (byTool[tool] || 0) + total;
  }
  for (const [key, t] of Object.entries(activity?.index?.tasks || {})) {
    const [date, , task] = key.split("|");
    if (date < fromKey) continue;
    const item = (byTask[task] ||= { task, tokens: 0, turns: 0 });
    item.tokens += t.tokens;
    item.turns += t.turns;
  }
  return { byTask: Object.values(byTask).sort((a, b) => b.tokens - a.tokens), byDay, byModel: Object.values(byModel).sort((a, b) => b.tokens - a.tokens), byProject: Object.values(byProject).sort((a, b) => b.tokens - a.tokens), byTool, min, max, unpriced, tokens, turns };
}

// Pixel width of an element, so SVG charts draw at real size instead of scaling their text.
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function UsageChart({ summary, days, now }) {
  const [hover, setHover] = useState(null);
  const [ref, w] = useWidth();
  const keys = Array.from({ length: days }, (_, i) => dayKey(new Date(now - (days - 1 - i) * 86400000)));
  const tools = Object.keys(summary.byTool).sort((a, b) => summary.byTool[b] - summary.byTool[a]);
  const totals = keys.map((k) => tools.reduce((sum, t) => sum + (summary.byDay[k]?.[t] || 0), 0));
  const peak = Math.max(1, ...totals);
  const h = 170, top = 16, gap = days > 60 ? 1 : days > 14 ? 3 : 6, bw = Math.max(1, (w - gap * (days - 1)) / days);
  if (!tools.length) return <p className="ai-facts">{msg("m_f32bb2d7e2079a90")}</p>;
  return (
    <div className="ai-chart" ref={ref}>
      <div className="ai-legend">
        {tools.map((t) => (
          <span key={t} style={{ "--brand": brandColor(t) }}>
            <i />
            {toolNames[t] || t}
          </span>
        ))}
        {hover !== null && (
          <b>
            {day(keys[hover] + "T12:00") + " · " + compact.format(totals[hover]) + msg("m_35f4cc9d05687a21")}
            {tools.filter((t) => summary.byDay[keys[hover]]?.[t]).map((t) => " · " + (toolNames[t] || t) + " " + compact.format(summary.byDay[keys[hover]][t]))}
          </b>
        )}
      </div>
      <svg width={w} height={h + 16} viewBox={`0 0 ${w} ${h + 16}`} role="img" aria-label={msg("m_026d7ace437a1dcc")} onMouseLeave={() => setHover(null)}>
        {[0.5, 1].map((f) => (
          <line key={f} x1="0" x2={w} y1={h - (h - top) * f} y2={h - (h - top) * f} className="grid" />
        ))}
        <text x="2" y="10" className="axis">{compact.format(peak)}</text>
        {keys.map((k, i) => {
          let y = h;
          const x = i * (bw + gap);
          return (
            <g key={k} onMouseEnter={() => setHover(i)}>
              <rect x={x} y="0" width={bw + gap} height={h} fill="transparent" />
              {tools.map((t) => {
                const value = summary.byDay[k]?.[t] || 0;
                if (!value) return null;
                const bh = Math.max(1, (value / peak) * (h - top));
                y -= bh;
                return <rect key={t} className="bar" x={x} y={y} width={bw} height={bh - (y + bh < h ? 1 : 0)} rx={Math.min(2, bw / 3)} fill={brandColor(t)} opacity={hover === null || hover === i ? 1 : 0.45} style={{ animationDelay: i * 12 + "ms" }} />;
              })}
            </g>
          );
        })}
        <text x="0" y={h + 13} className="axis">{day(keys[0] + "T12:00")}</text>
        <text x={w} y={h + 13} className="axis" textAnchor="end">{msg("m_5b09d3fe743098b8")}</text>
      </svg>
    </div>
  );
}

function HourStrip({ activity, now }) {
  const hours = Array.from({ length: 24 }, (_, i) => {
    const d = new Date(now - (23 - i) * 3600000);
    const key = dayKey(d) + "T" + String(d.getHours()).padStart(2, "0");
    const tools = {};
    for (const [k, v] of Object.entries(activity?.index?.hours || {})) {
      const [hour, tool] = k.split("|");
      if (hour === key) tools[tool] = v.tokens;
    }
    return { label: d.getHours() + ":00", tools, total: Object.values(tools).reduce((a, b) => a + b, 0) };
  });
  const peak = Math.max(1, ...hours.map((h) => h.total));
  return (
    <div className="ai-hours" role="img" aria-label={msg("m_0af843d430fe145a")}>
      {hours.map((h, i) => {
        const top = Object.entries(h.tools).sort((a, b) => b[1] - a[1])[0];
        return <i key={i} title={h.label + " · " + compact.format(h.total) + msg("m_35f4cc9d05687a21")} style={{ "--level": h.total ? 0.18 + 0.82 * (h.total / peak) : 0.05, "--brand": top ? brandColor(top[0]) : "#3a3a36", animationDelay: i * 18 + "ms" }} />;
      })}
    </div>
  );
}

function Kpi({ label, value, sub, tone, children }) {
  return (
    <div className="ai-kpi" data-tone={tone}>
      <span>{label}</span>
      <strong>{children ?? value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}

// AI monitoring: plans and every limit live, token activity and API-equivalent cost from local logs.
function SessionsCard({ activity, project, onResume, now }) {
  const [all, setAll] = useState(false);
  const here = project?.path || null;
  const list = (activity?.recent || []).filter((s) => all || (here && s.cwd === here));
  const resumable = (s) => here && s.cwd === here && ["claude", "codex"].includes(s.tool);
  return (
    <div className="ai-card">
      <header>
        <h3>{msg("m_0674cafa35c9fe7e")}</h3>
        <label className="ai-switch">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{msg("m_1191aff270da2a35")}</label>
      </header>
      <div className="ai-pickers">
        {["claude", "codex"].map((tool) => (
          <button key={tool} type="button" disabled={!onResume || !here} onClick={() => onResume(tool, "")} style={{ "--brand": brandColor(tool) }} title={msg("m_d03c9dd8881aadcb")}>
            <BrandTile id={tool} size={18} />
            {toolNames[tool]}{msg("m_1de20e36d4e7c2b9")}</button>
        ))}
      </div>
      {list.slice(0, 8).map((s) => (
        <div key={s.tool + s.id} className="ai-session" style={{ "--brand": brandColor(s.tool) }}>
          <BrandTile id={s.tool} size={22} />
          <div>
            <strong>{(s.model || toolNames[s.tool]) + (all ? " · " + (s.project || "—") : "")}</strong>
            <small>{s.turns + msg("m_983e63a3116acc1d") + compact.format(s.tokens) + msg("m_4779abf636026720") + ago(s.last, now)}</small>
          </div>
          <button
            type="button"
            disabled={!onResume || !resumable(s)}
            title={resumable(s) ? msg("m_f16c056f71237288") : msg("m_4118417580892483")}
            onClick={() => onResume(s.tool, s.id)}
          >{msg("m_26183306dcac3460")}</button>
        </div>
      ))}
      {!list.length && <p className="ai-facts">{here ? msg("m_547ae455268a20f9") : msg("m_d4ad95c89a470e94")}</p>}
    </div>
  );
}

// usage: the Spending report (measured tokens priced per project and filter), folded below the monitor.
export function AiAccounts({ call, project, onResume, jobs, usage }) {
  const [data, setData] = useState(null);
  const [activity, setActivity] = useState(null);
  const [range, setRange] = useState(30);
  const [loading, setLoading] = useState(false);
  const now = useNow();
  const busy = useRef(false);
  const load = async (manual) => {
    if (busy.current) return;
    busy.current = true;
    if (manual) setLoading(true);
    try {
      const result = await call("ai:accounts", {}, true);
      if (result) setData(result);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };
  const loadActivity = async () => {
    const result = await call("ai:activity", {}, true);
    if (result) setActivity(result);
  };
  useEffect(() => {
    load(true);
    loadActivity();
    const timer = setInterval(() => !document.hidden && load(false), pollMs);
    const slow = setInterval(() => !document.hidden && loadActivity(), activityPollMs);
    const onFocus = () => {
      load(false);
      loadActivity();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      clearInterval(slow);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  const setLive = async (enabled) => {
    await call("ai:claude-live", { enabled }, true);
    load(true);
  };
  const todayKey = dayKey(new Date(now));
  const monthKey = todayKey.slice(0, 8) + "01";
  const rangeKey = dayKey(new Date(now - (range - 1) * 86400000));
  const today = useMemo(() => summarize(activity, todayKey), [activity, todayKey]);
  const month = useMemo(() => summarize(activity, monthKey), [activity, monthKey]);
  const ranged = useMemo(() => summarize(activity, rangeKey), [activity, rangeKey]);
  const tools = [...(data?.clis || []), ...(data?.ides || [])];
  const subscription = tools.reduce((sum, t) => sum + (t.plan?.price || 0), 0);
  const unknownPlans = tools.filter((t) => t.plan && t.plan.price === null && t.plan.tier !== "api").map((t) => t.plan.label);
  const limits = (data?.clis || []).flatMap((t) => t.limits.map((l) => ({ ...l, tool: t })));
  const live = limits.filter((l) => !(l.resetsAt && Date.parse(l.resetsAt) <= now));
  const tightest = live.sort((a, b) => b.usedPercent - a.usedPercent)[0];
  const running = activity?.running || [];
  const value = subscription && month.max ? month.max / subscription : null;
  return (
    <section className="ai-accounts" aria-busy={loading}>
      <header className="ai-head">
        <span className="ai-pulse" aria-hidden="true" />
        <h2>{msg("m_6ef7c183fcb1b62d")}</h2>
        <small>{data ? msg("m_a11fb99debd1f0f4") + ago(data.checkedAt, now) : msg("m_df36efb05ab9a9e9")}</small>
        <span className="ai-info" tabIndex={0} title={msg("m_dba5e024b36fbb5c")}>
          <Info size={13} />
        </span>
        <button type="button" className="ai-open" aria-label={msg("m_63cd725787a8e21f")} disabled={loading} onClick={() => { load(true); loadActivity(); }}>
          <RefreshCw size={13} className={loading ? "ai-spin" : ""} />
        </button>
      </header>
      <div className="ai-kpis">
        <Kpi label="Today" sub={today.turns + " tur"}>
          <CountUp value={today.tokens} format={(n) => compact.format(Math.round(n))} /> <em>{msg("m_3c469e9d6c5875d3")}</em>
        </Kpi>
        <Kpi label="Today · API equivalent" sub={today.unpriced ? compact.format(today.unpriced) + " tokens unpriced" : "verified price"}>
          <CountUp value={today.max} format={usd} />
        </Kpi>
        <Kpi label="This month · API equivalent" sub={month.unpriced ? compact.format(month.unpriced) + " tokens unpriced" : month.turns + " tur"}>
          <CountUp value={month.max} format={usd} />
        </Kpi>
        <Kpi label="Monthly subscription" sub={unknownPlans.length ? "+ " + unknownPlans.join(", ") + " (no price)" : "list price"} value={subscription ? "≈ " + usd(subscription) : "—"} />
        <Kpi label="Running now" sub={running.length ? [...new Set(running.map((r) => toolNames[r.tool] || r.tool))].join(", ") : "no active CLI"} tone={running.length ? "live" : undefined}>
          <CountUp value={running.length} format={Math.round} />
        </Kpi>
        <Kpi
          label="Nearest limit"
          tone={tightest && (tightest.usedPercent >= 90 || tightest.runsOutAt) ? "warn" : undefined}
          sub={tightest ? tightest.tool.name + " · " + tightest.label + (tightest.runsOutAt ? " · " + countdown(Date.parse(tightest.runsOutAt) - now) + " ends in" : tightest.resetsAt ? " · ↻ " + countdown(Date.parse(tightest.resetsAt) - now) : "") : "no measurement"}
          value={tightest ? "%" + (100 - Math.round(tightest.usedPercent)) + " left" : "—"}
        />
      </div>
      <div className="ai-layout">
        <div className="ai-col">
          {data &&
            [
              ["Limits · CLI", data.clis],
              ["IDE", data.ides],
            ].map(([title, list]) =>
              list.length ? (
                <div key={title} className="ai-group">
                  <h3>{title}</h3>
                  <div className="ai-list">
                    {list.map((tool, i) => (
                      <ToolRow key={tool.kind + tool.id} tool={tool} now={now} call={call} index={i} onLive={setLive} />
                    ))}
                  </div>
                </div>
              ) : null,
            )}
          <SessionsCard activity={activity} project={project} onResume={onResume} now={now} />
          {jobs && (
            <div className="ai-card ai-jobs">
              <header>
                <h3>{msg("m_a7e479430caf4770")}</h3>
                <small>{msg("m_812377ce92a35730")}</small>
              </header>
              {jobs}
            </div>
          )}
        </div>
        <div className="ai-col">
          <div className="ai-card">
            <header>
              <h3>{msg("m_606aaa0be3664e84")}</h3>
              <div className="ai-range" role="tablist" aria-label={msg("m_9ea225b8da6f9cfa")}>
                {[7, 30, 90].map((d) => (
                  <button key={d} type="button" role="tab" aria-selected={range === d} onClick={() => setRange(d)}>
                    {d}{msg("m_5dfbedd40bfbf5f8")}</button>
                ))}
              </div>
            </header>
            <p className="ai-total">
              <strong>{compact.format(ranged.tokens)}</strong>{msg("m_4779abf636026720")}<strong>{ranged.min || ranged.max ? usd(ranged.min) + (Math.abs(ranged.max - ranged.min) > 0.01 ? "–" + usd(ranged.max) : "") : "—"}</strong>{msg("m_939df19667a449c5")}{ranged.unpriced > 0 && <small>{" · " + compact.format(ranged.unpriced) + msg("m_92cc56434ca49f58")}</small>}
            </p>
            {activity ? <UsageChart summary={ranged} days={range} now={now} /> : <p className="ai-facts">{msg("m_98826e7e893f552c")}</p>}
          </div>
          {value !== null && (
            <div className="ai-card ai-value">
              <Activity size={16} />
              <p>{msg("m_426d86fe9d2037bf")}<b>{usd(month.max)}</b>{msg("m_74fa949a1bd7a75c")}<b>{usd(subscription)}</b>.{" "}
                {value >= 1 ? <>{msg("m_167f78ce3fb7218e")}<b>{value.toLocaleString("en-US", { maximumFractionDigits: 1 })}{msg("m_b368a27931be4c13")}</b>{msg("m_7035ed034963b320")}</> : <>{msg("m_6d265e4b3abfbb3e")}</>}
              </p>
            </div>
          )}
          <div className="ai-split">
            <div className="ai-card">
              <header>
                <h3>{msg("m_1680a41d6556a307")}</h3>
              </header>
              {ranged.byModel.slice(0, 6).map((m) => (
                <div key={m.tool + m.model} className="ai-share" style={{ "--brand": brandColor(m.tool), "--share": m.tokens / (ranged.tokens || 1) }}>
                  <span title={m.model}>{m.model}</span>
                  <small>{compact.format(m.tokens) + " · " + (m.cost !== null ? usd(m.cost) : msg("m_f763f57eecdb2fe5"))}</small>
                  <i />
                </div>
              ))}
              {!ranged.byModel.length && <p className="ai-facts">{msg("m_ba1489c3ed913e95")}</p>}
            </div>
            <div className="ai-card">
              <header>
                <h3>{msg("m_30bcb5bccd3e2e26")}</h3>
              </header>
              {ranged.byProject.slice(0, 6).map((p) => {
                const top = Object.entries(p.tools).sort((a, b) => b[1] - a[1])[0]?.[0];
                return (
                  <div key={p.project} className="ai-share" style={{ "--brand": brandColor(top), "--share": p.tokens / (ranged.tokens || 1) }}>
                    <span title={p.project}>{p.project}</span>
                    <small>{compact.format(p.tokens)}</small>
                    <i />
                  </div>
                );
              })}
              {!ranged.byProject.length && <p className="ai-facts">{msg("m_ba1489c3ed913e95")}</p>}
            </div>
            <div className="ai-card">
              <header>
                <h3>{msg("m_dda5e26575207ebe")}</h3>
                <small>{msg("m_33591c7795dfaf93")}</small>
              </header>
              {ranged.byTask.slice(0, 6).map((t) => (
                <div key={t.task} className="ai-share" style={{ "--brand": "var(--accent, #6b7cff)", "--share": t.tokens / (ranged.byTask[0]?.tokens || 1) }}>
                  <span title={t.task}>{t.task}</span>
                  <small>{compact.format(t.tokens)}</small>
                  <i />
                </div>
              ))}
              {!ranged.byTask.length && <p className="ai-facts">{msg("m_07d8c9475e9fd0ba")}</p>}
            </div>
          </div>
          <div className="ai-card">
            <header>
              <h3>{msg("m_9ca1032a57881fd9")}</h3>
              <small>{running.length ? running.length + msg("m_5671885b69f47078") : msg("m_218cd1c5453bd661")}</small>
            </header>
            {activity && <HourStrip activity={activity} now={now} />}
            {running.map((r, i) => (
              <div key={i} className="ai-running" style={{ "--brand": brandColor(r.tool) }}>
                <BrandTile id={r.tool} size={20} />
                <span>{toolNames[r.tool] || r.tool}</span>
                <small>{r.seconds !== null ? span(r.seconds * 1000 + (now - Date.parse(activity.scannedAt))) + msg("m_39004394018b885c") : msg("m_f5c3d31594e289e0")}</small>
              </div>
            ))}
          </div>
        </div>
      </div>
      {usage}
    </section>
  );
}
