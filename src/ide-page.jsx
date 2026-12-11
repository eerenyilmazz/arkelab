import { msg } from "./i18n.mjs";
import React, { useEffect, useRef, useState } from "react";
export function IdePage({
  project,
  call,
  update,
  obscured = false,
  autoOpen = 0,
  onAutoOpenHandled,
}) {
  const [editors, setEditors] = useState(null),
    [url, setUrl] = useState("http://127.0.0.1:3000/"),
    [connection, setConnection] = useState({ status: "disconnected" }),
    [busy, setBusy] = useState(false),
    [settingsOpen, setSettingsOpen] = useState(false),
    [notice, setNotice] = useState("");
  const host = useRef(null);
  const opening = useRef(false);
  const openEditor = async () => {
    if (!project || opening.current) return;
    opening.current = true;
    await run(async () => {
      const result = await call("ide:auto-open", { projectId: project });
      if (result) {
        setConnection(result);
        setSettingsOpen(false);
      }
    }).finally(() => {
      opening.current = false;
    });
  };
  useEffect(() => {
    if (autoOpen) {
      onAutoOpenHandled?.();
      openEditor();
    }
  }, [autoOpen]);
  useEffect(() => {
    let alive = true,
      pending = false;
    call("editor:list", {}, true).then((value) => {
      if (alive) setEditors(value);
    });
    if (project)
      call("ide:connection", { projectId: project }, true).then((value) => {
        if (alive && value) {
          setConnection(value);
          if (value.url) setUrl(value.url);
        }
      });
    const timer = setInterval(async () => {
      if (!project || pending) return;
      pending = true;
      try {
        const value = await call(
          "ide:connection",
          { projectId: project },
          true,
        );
        if (alive && value)
          setConnection((old) =>
            old.status === value.status &&
            old.error === value.error &&
            JSON.stringify(old.preparation) ===
              JSON.stringify(value.preparation)
              ? old
              : value,
          );
      } finally {
        pending = false;
      }
    }, 1500);
    return () => {
      alive = false;
      clearInterval(timer);
      call("ide:hide", {}, true);
    };
  }, [project]);
  useEffect(() => {
    if (
      !project ||
      !["ready", "loading"].includes(connection.status) ||
      obscured
    ) {
      call("ide:hide", {}, true);
      return;
    }
    let frame,
      alive = true;
    const position = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!alive || !host.current) return;
        const top = host.current.getBoundingClientRect().top;
        host.current.style.height = `${Math.max(260, innerHeight - top - 24)}px`;
        const r = host.current.getBoundingClientRect();
        const x = Math.max(0, r.x),
          y = Math.max(0, r.y),
          right = Math.min(innerWidth, r.right),
          bottom = Math.min(innerHeight, r.bottom);
        call(
          "ide:bounds",
          {
            projectId: project,
            rect: { x, y, width: right - x, height: bottom - y },
          },
          true,
        );
      });
    };
    const observer = new ResizeObserver(position);
    if (host.current) {
      observer.observe(host.current);
      observer.observe(host.current.parentElement);
    }
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    position();
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      call("ide:hide", {}, true);
    };
  }, [project, connection.status, obscured, settingsOpen]);
  const run = async (action) => {
    setBusy(true);
    setNotice("");
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };
  const preference = editors?.preference || { id: "auto", mode: "new" };
  return (
    <section
      className={`ide-page ${connection.status === "ready" ? "ide-connected" : ""}`}
    >
      {connection.status === "ready" && (
        <div className="ide-connected-toolbar">
          <span role="status">{msg("m_ec4b22682a3fc569")}</span>
          <button
            onClick={() => setSettingsOpen(!settingsOpen)}
            aria-expanded={settingsOpen}
          >
            {msg("m_762b794fc042f40d")}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await call("ide:close");
                if (result) setConnection(result);
              })
            }
          >
            {msg("m_bec5e8ec240b4695")}
          </button>
        </div>
      )}
      {(connection.status !== "ready" || settingsOpen) && (
        <>
          <section className="ide-auto-start">
            <div>
              <h2>{msg("m_1b38efed644e54f8")}</h2>
              <p>{msg("m_353b7e488937d14d")}</p>
            </div>
            <button disabled={!project || busy} onClick={openEditor}>
              {busy ? msg("m_3d4115827bce8461") : msg("m_3f580e4d843a6097")}
            </button>
            {busy && (
              <p role="status" aria-live="polite">
                {connection.preparation?.message || msg("m_3d4115827bce8461")}
              </p>
            )}
            {connection.preparation?.phase === "failed" && (
              <p role="status">{connection.preparation.message}</p>
            )}
          </section>
          <details className="ide-preferences">
            <summary>{msg("m_c65714021736aeba")}</summary>
            <div className="ide-launch-row">
              <div>
                <h2>{msg("m_7d2f75b486a05d15")}</h2>
                <p>{msg("m_6eee22b583ee3ff6")}</p>
              </div>
              <button
                disabled={!project || busy}
                onClick={() =>
                  run(async () => {
                    const result = await call("editor:open", {
                      projectId: project,
                    });
                    if (result)
                      setNotice(
                        `Project open request sent to ${result.editor}.`,
                      );
                  })
                }
              >
                {msg("m_22dd480da341b550")}
              </button>
            </div>
            <details className="ide-preferences">
              <summary>{msg("m_e99d0d9e7d29ad93")}</summary>
              <div className="service-form">
                <label>
                  {msg("m_08a97a800e68af83")}
                  <select
                    value={preference.id}
                    onChange={async (e) => {
                      if (
                        await update("editor:settings", {
                          id: e.target.value,
                          mode: preference.mode,
                        })
                      )
                        setEditors(await call("editor:list"));
                    }}
                  >
                    <option value="auto">{msg("m_f4670eaa654000b1")}</option>
                    {(editors?.editors || []).map((editor) => (
                      <option key={editor.id} value={editor.id}>
                        {editor.name} ·{" "}
                        {editor.installed
                          ? msg("m_b0ba7377089d3511")
                          : msg("m_acb74a2c645c1762")}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {msg("m_0b89dd7b32c3439d")}
                  <select
                    value={preference.mode}
                    onChange={async (e) => {
                      if (
                        await update("editor:settings", {
                          id: preference.id,
                          mode: e.target.value,
                        })
                      )
                        setEditors(await call("editor:list"));
                    }}
                  >
                    <option value="new">{msg("m_c798f085bcd80746")}</option>
                    <option value="reuse">{msg("m_3b9dbcfe5c112329")}</option>
                  </select>
                </label>
              </div>
              <button
                onClick={async () => setEditors(await call("editor:list"))}
              >
                {msg("m_f0ec822b70a8b9a7")}
              </button>
            </details>
          </details>
          {notice && <p role="status">{notice}</p>}
          <details className="embedded-ide-setup">
            <summary>{msg("m_1b4219263dc2ccfc")}</summary>
            <h2>{msg("m_096bf9240188729a")}</h2>
            <p>{msg("m_c0f6bf37d80ba688")}</p>
            <details>
              <summary>{msg("m_f7026b48e4ed41e8")}</summary>
              <p>{msg("m_36d67c547732c599")}</p>
            </details>
            <form
              className="ide-connect-row"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const result = await call("ide:connect", {
                    projectId: project,
                    url,
                  });
                  if (result) {
                    setConnection(result);
                    setSettingsOpen(false);
                  }
                });
              }}
            >
              <label>
                {msg("m_d50b3fc39a51bca3")}
                <input
                  aria-label={msg("m_d50b3fc39a51bca3")}
                  value={url}
                  disabled={busy}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={msg("m_c51203df6e75a968")}
                  required
                />
              </label>
              <button disabled={!project || busy}>
                {busy ? msg("m_4969bd47aafa8fed") : msg("m_20ee5414590f9242")}
              </button>
              {connection.status !== "disconnected" &&
                connection.status !== "ready" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const result = await call("ide:close");
                        if (result) setConnection(result);
                      })
                    }
                  >
                    {msg("m_bec5e8ec240b4695")}
                  </button>
                )}
            </form>
            <p className="ide-connection-status" role="status">
              {connection.status === "ready"
                ? msg("m_6ba3766be093d594")
                : connection.status === "failed"
                  ? connection.error || msg("m_5f167a500611dc5e")
                  : connection.status === "loading"
                    ? msg("m_1187ee5ebeae6d77")
                    : msg("m_97ee3578641cd748")}
            </p>
          </details>
        </>
      )}
      {connection.status === "ready" ? (
        <div
          className="ide-host"
          ref={host}
          aria-label={msg("m_fc82a034f08c3bae")}
        />
      ) : (
        <div className="ide-empty">
          <h3>{msg("m_9bfe947980079e67")}</h3>
          <p>{msg("m_5b843067393f7ef3")}</p>
        </div>
      )}
    </section>
  );
}
