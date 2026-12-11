import { msg } from './i18n.mjs';
import React, { useEffect, useMemo, useState } from "react";
import { KeyRound, LogIn, Monitor, Plus, ShieldCheck, Smartphone, Trash2, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import "./mobile-control.css";

function seen(value) {
  if (!value) return "Not connected yet";
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60000);
  return minutes < 2 ? "Connected now" : minutes < 60 ? minutes + " min ago" : new Date(value).toLocaleString();
}

// The Tailscale OAuth client that lets this computer add phones without a browser step. Set once; the secret
// stays encrypted on this computer.
function MobileKeys({ call }) {
  const [keys, setKeys] = useState(null), [form, setForm] = useState({ clientId: "", secret: "", tag: "tag:arkelab-phone" }), [busy, setBusy] = useState(false);
  useEffect(() => { call("mobile:keys-status", {}, true).then((value) => value && setKeys(value)); }, []);
  if (!keys) return null;
  const save = async () => {
    setBusy(true);
    try { const value = await call("mobile:keys-save", form); if (value) { setKeys(value); setForm({ ...form, secret: "" }); } } finally { setBusy(false); }
  };
  if (keys.configured)
    return <p className="mobile-keys-on"><KeyRound size={13} />{msg("m_cdfd9419fcd8c65d")}{keys.tag}).<button type="button" className="mobile-link" onClick={async () => { const value = await call("mobile:keys-clear", {}); if (value) setKeys(value); }}>{msg("m_fa44d000c31ac54a")}</button></p>;
  return (
    <details className="mobile-keys">
      <summary><KeyRound size={13} />{msg("m_9cd548a348f9e67a")}</summary>
      <ol>
        <li>{msg("m_e0c6970bd1c15b13")}<b>{msg("m_b84b04a8127d955c")}</b>: <code>{msg("m_d30f353623db00cd")}{"{"}{msg("m_0107123096e3fbef")}{"}"}</code>{msg("m_75e412f73ddabd28")}</li>
        <li><b>{msg("m_9ecab783d0b43a1f")}</b>{msg("m_b14c19cf18f3fd1f")}<b>{msg("m_297d188c2a76d2c4")}</b>{msg("m_a63bb1265a582689")}<code>{msg("m_fff3428339fcc7c3")}</code>.</li>
        <li>{msg("m_df0409ae40e86f55")}</li>
      </ol>
      <div className="mobile-keys-form">
        <input aria-label={msg("m_c6ab9ca5a7231246")} placeholder={msg("m_834ab3523c62cc56")} value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} autoComplete="off" />
        <input aria-label={msg("m_b04563e8a2c13d22")} placeholder={msg("m_acbb3a00b0c68113")} type="password" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} autoComplete="off" />
        <input aria-label={msg("m_bc91fce11d6fef82")} value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} />
        <button type="button" className="primary" disabled={busy || !form.clientId.trim() || !form.secret.trim()} onClick={save}>{busy ? msg("m_bb519ae64f74b470") : msg("m_c1fe2ecdff02ec1d")}</button>
      </div>
    </details>
  );
}

// Phone access through ArkeLab's own tailnet node (no Tailscale app): one switch, a one-time network
// login, a large pairing code, and the paired phones with their screen access.
export function MobileAccess({ state, call }) {
  const [devices, setDevices] = useState([]),
    [transport, setTransport] = useState({ running: false, endpoint: null, tailnet: null }),
    [pairing, setPairing] = useState(null),
    [enrolling, setEnrolling] = useState(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [now, setNow] = useState(Date.now());
  const net = transport.tailnet || {};
  const refresh = async () => {
    const [list, connection] = await Promise.all([call("mobile:status", {}, true), call("mobile:transport-status", {}, true)]);
    if (list) setDevices(list.devices || []);
    if (connection) setTransport(connection);
  };
  // Faster while the network is starting or waiting for its login, so the page follows the browser sign-in.
  const settling = ["Starting", "NeedsLogin", "NeedsFunnel", "NoState"].includes(net.state);
  useEffect(() => { refresh(); const timer = setInterval(refresh, settling ? 1500 : 5000); return () => clearInterval(timer); }, [state.profile?.id, settling]);
  useEffect(() => { setPairing(null); setEnrolling(null); }, [state.profile?.id]);
  // The phone's network node is being approved in this computer's browser; the code appears once it is.
  useEffect(() => {
    if (!enrolling) return;
    const timer = setInterval(async () => {
      const result = await call("mobile:pair-status", {}, true);
      if (!result || result.state === "waiting") return result && setEnrolling(result);
      setEnrolling(null);
      if (result.state === "ready") { setNow(Date.now()); setPairing(result.pairing); }
      else setNotice(result.error || "Could not create the network record for the phone");
    }, 1000);
    return () => clearInterval(timer);
  }, [!!enrolling]);
  const closePairing = () => { setPairing(null); setEnrolling(null); call("mobile:pair-cancel", {}, true); };
  // While a code is on screen the list is polled, so a paired phone shows up and the code closes itself.
  useEffect(() => {
    if (!pairing) return;
    const known = new Set(devices.map((device) => device.id));
    const timer = setInterval(async () => {
      setNow(Date.now());
      if (Date.parse(pairing.expiresAt) <= Date.now()) { closePairing(); setNotice("The code expired; press Add phone again."); return; }
      const list = await call("mobile:status", {}, true);
      const added = list?.devices?.find((device) => !known.has(device.id));
      if (list) setDevices(list.devices || []);
      if (added) { closePairing(); setNotice(added.name + " paired. Press Screen next to it to turn on the screen."); }
    }, 1000);
    return () => clearInterval(timer);
  }, [pairing]);
  const payload = useMemo(() => (pairing && transport.endpoint ? JSON.stringify({ ...pairing, endpoint: transport.endpoint }) : null), [pairing, transport.endpoint]);
  const on = net.state && net.state !== "Stopped";
  const run = async (action) => {
    setBusy(true);
    try {
      const result = await call(action, {});
      if (result) setTransport(result);
      return result;
    } finally { setBusy(false); }
  };
  const toggle = async () => {
    const result = await run(on ? "mobile:transport-stop" : "mobile:transport-start");
    if (result && !result.running) closePairing();
    setNotice("");
  };
  const addPhone = async () => {
    setBusy(true);
    try {
      const result = await call("mobile:pair", { name: "Phone " + (devices.length + 1), capabilities: ["read", "start", "interact", "stop", "respond"] });
      if (result) { setEnrolling(result); setNotice(""); }
    } finally { setBusy(false); }
  };
  const revoke = async (device) => {
    const result = await call("mobile:revoke", { id: device.id });
    if (result) { setDevices(result.devices || []); setNotice(device.name + " access removed."); }
  };
  const screen = async (device, allowed) => {
    const result = await call("mobile:screen", { id: device.id, allowed });
    if (result) setDevices(result.devices || []);
  };
  const left = pairing ? Math.max(0, Math.round((Date.parse(pairing.expiresAt) - now) / 1000)) : 0;
  const label = transport.running ? "Connection open" : net.state === "NeedsLogin" ? "Waiting for network sign-in" : net.state === "NeedsFunnel" ? "Waiting for Funnel approval" : on ? "Connecting…" : "Connection closed";
  const problem = net.blocked ? "Phone access is off in this version because a known security vulnerability was found in the network component (" + net.blocked + "). It turns on by itself with the next ArkeLab update once a fix is released." : net.available === false ? "The ArkeLab network component is missing in this installation: it could not be downloaded during the update. Check your internet connection and update ArkeLab again; in a development copy npm run tailnet:build is enough." : net.state === "Error" ? "Could not start the network: " + (net.error || "unknown error") : null;
  return (
    <div className="mobile-page">
      <header className="mobile-head">
        <div>
          <p>{msg("m_0d0b6e574fba59a3")}</p>
        </div>
        <div className={"mobile-switch" + (transport.running ? " on" : "")}>
          <span className="mobile-dot" />
          <span>{label}</span>
          <button type="button" disabled={busy} onClick={toggle}>{on ? msg("m_7b31a9fc4816824b") : msg("m_dcc084f9a2e12f9c")}</button>
        </div>
      </header>
      {problem && <p className="mobile-callout">{problem}</p>}
      <div className="mobile-grid">
        <article className="mobile-card mobile-add">
          {enrolling ? (
            <>
              <button type="button" className="mobile-close" aria-label={msg("m_39a8d28c1c6b8f0c")} onClick={closePairing}><X size={16} /></button>
              <span className="mobile-add-icon"><LogIn size={28} /></span>
              <strong>{msg("m_c46f3d9fcaba3b51")}</strong>
              <small>{msg("m_2d2318b05dae1b5e")}</small>
              <button type="button" disabled={!enrolling.authURL} onClick={() => call("mobile:pair-link", {})}><LogIn size={15} />{msg("m_1a05c23d19764fef")}</button>
            </>
          ) : net.state === "NeedsFunnel" ? (
            <>
              <span className="mobile-add-icon"><ShieldCheck size={28} /></span>
              <strong>{msg("m_b487ef4922a45f87")}</strong>
              <small>{msg("m_0ff02e0714a82253")}</small>
              <button type="button" className="primary" disabled={busy || !net.authURL} onClick={() => run("mobile:tailnet-login")}><ShieldCheck size={15} />{msg("m_4e92d2067eca2f20")}</button>
            </>
          ) : net.state === "NeedsLogin" ? (
            <>
              <span className="mobile-add-icon"><LogIn size={28} /></span>
              <strong>{msg("m_5f67403be02ab423")}</strong>
              <small>{msg("m_4068b6acb9c9521c")}</small>
              <button type="button" className="primary" disabled={busy || !net.authURL} onClick={() => run("mobile:tailnet-login")}><LogIn size={15} />{msg("m_25f9f5f9329eda0c")}</button>
            </>
          ) : pairing && payload ? (
            <>
              <button type="button" className="mobile-close" aria-label={msg("m_39a8d28c1c6b8f0c")} onClick={closePairing}><X size={16} /></button>
              <div className="mobile-qr"><QRCodeSVG value={payload} size={360} level="L" bgColor="#f3f0e7" fgColor="#191918" includeMargin /></div>
              <strong>{msg("m_df0f49b2a0ab5875")}</strong>
              <small>{msg("m_55fc8589962f99eb")}{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}{msg("m_fde70fbe65a21e29")}</small>
            </>
          ) : (
            <>
              <span className="mobile-add-icon"><Smartphone size={30} /></span>
              <strong>{msg("m_eb1ff834ee5427b8")}</strong>
              <small>{transport.running ? msg("m_ae48192c3c63d26e") : msg("m_cf8bccf07f4339df")}</small>
              <button type="button" className="primary" disabled={busy || !transport.running} onClick={addPhone}><Plus size={15} />{msg("m_7c79edbf57b168a7")}</button>
            </>
          )}
        </article>
        <article className="mobile-card">
          <h3>{msg("m_29399aa80603b2cd")}</h3>
          {devices.length ? devices.map((device) => {
            const allowed = device.capabilities?.includes("screen");
            return (
              <div className="mobile-device" key={device.id}>
                <Smartphone size={16} />
                <span><strong>{device.name}</strong><small>{seen(device.lastSeenAt)}</small></span>
                <button type="button" className={"mobile-screen" + (allowed ? " on" : "")} aria-pressed={allowed} title={allowed ? msg("m_9dcee79d54983afb") : msg("m_5f346c90b80f100f")} onClick={() => screen(device, !allowed)}><Monitor size={13} />{msg("m_a9621b13dd117d91")}</button>
                <button type="button" aria-pressed={device.capabilities.includes("github")} onClick={async () => {
                  const next = await call("mobile:github", { id: device.id, allowed: !device.capabilities.includes("github") });
                  if (next) setDevices(next.devices);
                }}>{msg("m_d5f49cefa41f0ff7")}</button>
                <button type="button" className="icon" aria-label={device.name + msg("m_3a466f156497312b")} onClick={() => revoke(device)}><Trash2 size={14} /></button>
              </div>
            );
          }) : <p className="mobile-empty">{msg("m_39d16252d30d2839")}</p>}
          {notice && <p className="mobile-notice" role="status"><ShieldCheck size={13} />{notice}</p>}
        </article>
      </div>
      {!net.system && <MobileKeys call={call} />}
      <p className="mobile-foot">
        {transport.running && net.dnsName ? msg("m_1c893666ec20a7da") + net.dnsName + (net.system ? msg("m_9bb10e06452f1396") : "") + " · " : ""}
        {net.system ? msg("m_48b8eb61ea5933af") : msg("m_a7adfd4e67aa4914")}
        {transport.running && !net.system && <button type="button" className="mobile-link" onClick={() => run("mobile:tailnet-logout")}>{msg("m_60a81710e6a0aeff")}</button>}
      </p>
    </div>
  );
}
