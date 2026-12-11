import { msg } from "./i18n.mjs";
import React from "react";
import { GithubProjects } from "./github-projects.jsx";

// Single-user build: the account page only holds the GitHub connection.
export function AccountsPage({ state, call, refresh }) {
  return (
    <section className="domain-page accounts-page">
      <h2>{msg("m_e1236ab8eb4e1209")}</h2>
      <GithubProjects call={call} refresh={refresh} projects={state.projects} />
    </section>
  );
}
