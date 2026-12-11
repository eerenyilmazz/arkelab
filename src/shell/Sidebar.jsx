import { msg } from "../i18n.mjs";
import React, { useState } from "react";
import { ChevronRight, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2 } from "lucide-react";
import { ClassicNav } from "../classic-nav.jsx";
import { ProjectList } from "../project-list.jsx";
import { Mark } from "./Mark.jsx";
import styles from "./shell.module.css";

export function Sidebar({
  state,
  view,
  nav,
  sessions,
  project,
  collapsed,
  rail,
  overlay,
  onToggle,
  onSelectView,
  onSelectProject,
  onOpenPalette,
  onAdd,
  onManage,
  onRemoveProject,
}) {
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState(null);
  const shortcut = navigator.platform.includes("Mac") ? "⌘B" : "Ctrl+B";
  const toggleLabel = collapsed ? msg("m_f33339811597b043") : msg("m_3a8a5af7d9b2ef88");
  const profileName = state.identity?.username || state.profile?.name || msg("m_cc98415a58579ce0");
  const accountLabel = msg("m_37a3fb89ce72c145");
  const github = state.githubProfile;
  const githubLabel = github?.connected ? `GitHub connected · @${github.login}` : "GitHub not connected";
  const avatar = github?.connected && github.avatarUrl !== failedAvatar ? github.avatarUrl : null;
  const hiddenDrawer = overlay && collapsed;
  return (
    <>
      <aside
        className={`sidebar${rail ? " is-rail" : ""}${overlay ? " is-overlay" : ""}${collapsed ? " is-collapsed" : ""}`}
        data-collapsed={collapsed ? "true" : "false"}
        aria-label={msg("m_8c8ad8b71a12c73f")}
        aria-hidden={hiddenDrawer ? true : undefined}
        inert={hiddenDrawer ? true : undefined}
      >
        <div className={styles.brandRow}>
          <a
            className="brand"
            href="#"
            onClick={(event) => {
              event.preventDefault();
              onSelectView("overview");
            }}
          >
            <Mark />
            <span>
              {msg("m_a20e8a7a3932b60d")}
              <span className="brand-light">{msg("m_a51146d38077ff99")}</span>
              <small>{msg("m_a84e1c3b5ba52e2c")}</small>
            </span>
          </a>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={!collapsed}
            aria-keyshortcuts="Control+B Meta+B"
            aria-label={toggleLabel}
            title={msg("m_e11f55b693d8b236", { value0: (toggleLabel), value1: (shortcut) })}
            onClick={onToggle}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
        <div className={`scope ${styles.profileCard}`}>
          <button
            type="button"
            className={styles.profileHit}
            title={msg("m_75414c222f58efca", { value0: (accountLabel), value1: (githubLabel) })}
            aria-label={msg("m_1b4bceafa2b8a784", { value0: (profileName), value1: (accountLabel), value2: (githubLabel) })}
            onClick={() => onSelectView("profiles")}
          >
            <span className={`avatar ${styles.profileAvatar}`} data-github-connected={github?.connected === true}>
              {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" onError={() => setFailedAvatar(avatar)} /> : msg("m_3c4e58eff203b042")}
            </span>
            <span>
              {profileName}
              <small className={styles.githubStatus}>{github?.connected ? msg("m_d91cbfb52547e5f2", { value0: (github.login) }) : githubLabel}</small>
            </span>
          </button>
          <button
            type="button"
            className={styles.profileMenuButton}
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            aria-label={accountLabel}
            title={accountLabel}
            onClick={() => setAccountOpen((open) => !open)}
          >
            <ChevronRight size={15} />
          </button>
          {accountOpen && (
            <div className={styles.profileMenu} role="menu">
              <button type="button" role="menuitem" onClick={() => { setAccountOpen(false); onSelectView("profiles"); }}>{accountLabel}</button>
            </div>
          )}
        </div>
        <button className="command" title={msg("m_e7c176b9b65c3b0d")} aria-label={msg("m_e7c176b9b65c3b0d")} onClick={onOpenPalette}>
          <Search size={15} />
          <span className="shell-copy">
            {msg("m_e7c176b9b65c3b0d")}{" "}
            <kbd>{navigator.platform.includes("Mac") ? msg("m_8296d6201abf4219") : msg("m_854f7b248f9dad31")}</kbd>
          </span>
        </button>
        {rail && (
          <button type="button" className={styles.railAdd} aria-label={msg("m_9832bc6cdd904525")} title={msg("m_9832bc6cdd904525")} onClick={() => onAdd({ type: "project", company: true })}>
            <Plus size={16} />
          </button>
        )}
        <ProjectList
          state={state}
          project={project}
          sectionOpen={projectsOpen}
          onToggleSection={() => setProjectsOpen((open) => !open)}
          select={(id) => {
            onSelectProject(id);
            if (["profiles", "storage", "organization", "scope", "settings"].includes(view)) onSelectView("overview");
          }}
          onAdd={onAdd}
          onManage={onManage}
          onRemove={onRemoveProject}
        />
        <section className="side-section nav-section">
          <ClassicNav nav={nav} view={view} select={onSelectView} sessions={sessions} />
        </section>
        <div className="sidebar-bottom">
          <button className={["settings", "profiles", "integrations", "storage", "knowledge"].includes(view) ? "selected" : ""} title={msg("m_e7d1edc741f30f48")} aria-label={msg("m_e7d1edc741f30f48")} onClick={() => onSelectView("settings")}>
            <Settings2 size={17} />
            {msg("m_4bff183ea826517b")}
          </button>
        </div>
      </aside>
      {overlay && !collapsed && (
        <button type="button" className={styles.backdrop} aria-label={msg("m_6d40d64535741964")} onClick={onToggle} />
      )}
    </>
  );
}
