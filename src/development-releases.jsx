import { msg, locale } from './i18n.mjs';
import React, { useEffect, useState } from "react";
export function ReleaseManager({ call }) {
  const [data, setData] = useState(null),
    [label, setLabel] = useState(""),
    [busy, setBusy] = useState(false),
    [launcherPlan, setLauncherPlan] = useState(null),
    [launcherNotice, setLauncherNotice] = useState("");
  useEffect(() => setLauncherPlan(null), [data?.selectedId]);
  useEffect(() => {
    let active = true;
    call("dev:releases").then((d) => {
      if (active) setData(d);
    });
    return () => {
      active = false;
    };
  }, []);
  const run = async (action, args) => {
    if (busy) return;
    setBusy(true);
    try {
      const d = await call(action, args);
      if (d) setData(d);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <h2>{msg("m_b7ee318c048f7cbd")}</h2>
      <p>{msg("m_95ee8816d13128f0")}</p>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          run("dev:register", { label });
        }}
      >
        <label>{msg("m_2c258dedf2b420df")}<input
            required
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={msg("m_f2c821dc7323cf1c")}
          />
        </label>
        <button disabled={busy}>{msg("m_ccbcb3a5e2a5338f")}</button>
      </form>
      {!data?.builds.length && (
        <p className="empty-state">{msg("m_d4e8f1ba70a913a2")}</p>
      )}
      {data?.builds.map((b) => (
        <ReleaseRecord
          key={b.id}
          {...{ b, run, busy }}
          selected={data.selectedId === b.id}
        />
      ))}
      <button
        disabled={
          busy ||
          !data?.selections.some(
            (s) => s.selectedId === data.selectedId && s.previousId,
          )
        }
        onClick={() => run("dev:rollback")}
      >{msg("m_7c00af9bf1eca570")}</button>
      <p>{msg("m_f1ddfdb19cc41f3c")}</p>
      <h3>{msg("m_54fe6f63d2811697")}</h3><p>{msg("m_017a053d9cf34904")}</p>
      <button disabled={busy || !data?.selectedId} onClick={async () => { setBusy(true); try { setLauncherPlan(await call("dev:launcher-plan")); } finally { setBusy(false); } }}>{msg("m_a5a1e5bcf5743229")}</button>
      {launcherPlan && <section className="files-plan"><h4>{msg("m_b9225a5cce916983")}</h4><p>{launcherPlan.script}</p>{launcherPlan.shortcuts.map(file => <p key={file}>{file}</p>)}<details><summary>{msg("m_02a6d6fdd823c0fa")}</summary><pre>{launcherPlan.content}</pre></details><button disabled={busy} onClick={async () => { setBusy(true); try { const result = await call("dev:launcher-apply", { id: launcherPlan.id, hash: launcherPlan.hash }); if (result) { setLauncherNotice(`${result.written} ARKELAB shortcuts updated`); setLauncherPlan(null); } } finally { setBusy(false); } }}>{msg("m_43440b4da9be30db")}</button></section>}
      {launcherNotice && <p role="status">{launcherNotice}</p>}
    </section>
  );
}
function ReleaseRecord({ b, run, busy, selected }) {
  const [tested, setTested] = useState(b.tested),
    [reviewed, setReviewed] = useState(b.reviewed),
    [note, setNote] = useState(b.note || "");
  return (
    <article className="proposal">
      <h3>
        {b.label}
        {selected ? msg("m_9d7d1c13f497e3c2") : ""}
      </h3>
      <code>{b.exe}</code>
      <p>{msg("m_28832f0bec72214b")}<code>{b.dataDir}</code>
      </p>
      <small>{msg("m_7efe0a8d5de7fa4e")}{b.archiveHash}</small>
      <div className="actions">
        <button disabled={busy} onClick={() => run("dev:launch", { id: b.id })}>{msg("m_8aa10ff07073fdab")}</button>
        <button
          disabled={busy || !b.tested || !b.reviewed || selected}
          onClick={() => run("dev:select", { id: b.id })}
        >{msg("m_5069e43b2a6cc3f5")}</button>
      </div>
      {!b.lastLaunchedAt && !b.seededFromMigration && (
        <details>
          <summary>{msg("m_b443aa7d2d99f4ee")}</summary>
          <p>{msg("m_1883f995df9ceb85")}</p>
          <button
            disabled={busy}
            onClick={() => run("dev:seed-migration", { id: b.id })}
          >{msg("m_8aa350a28c2d509f")}</button>
        </details>
      )}
      {b.seededFromMigration && (
        <p>{msg("m_2a39716696bc652a")}{b.seededFromMigration.schema}{msg("m_56a67e5d304d78da")}</p>
      )}
      <form
        className="stack-form"
        onSubmit={(e) => {
          e.preventDefault();
          run("dev:review", { id: b.id, values: { tested, reviewed, note } });
        }}
      >
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={tested}
            onChange={(e) => setTested(e.target.checked)}
          />{msg("m_242f74f61bc616e2")}</label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={reviewed}
            onChange={(e) => setReviewed(e.target.checked)}
          />{msg("m_81792c7fa6f834cf")}</label>
        <label>{msg("m_76e77176cbd474ff")}<textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            required
            minLength={5}
            maxLength={2000}
          />
        </label>
        <button disabled={busy || !b.lastLaunchedAt}>{msg("m_2818d526a9d409fb")}</button>
      </form>
      {b.reviewedAt && (
        <p>{msg("m_b34fb0980b756958")}{new Date(b.reviewedAt).toLocaleString(locale)}{msg("m_2d8133425e5c6b07")}</p>
      )}
    </article>
  );
}
