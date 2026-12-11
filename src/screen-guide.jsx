import { msg } from "./i18n.mjs";
import React from "react";
const guides = {
  terminal: [
    "Run your commands or a Claude/Codex/Gemini session in the project folder. Output and provider approvals show in the terminal.",
    "Edit files in the IDE",
    "ide",
  ],
  agents: [
    "Manage tool requests and approvals of Codex programmatic sessions. Use Terminals for daily chat and AI tools for skill, hook and MCP settings.",
    "Skill, hook and MCP settings",
    "ai-tools",
  ],
  models: [
    "Connect a local model endpoint and try it with a tool-free request. This screen does not manage code-writing CLI agent sessions.",
    "Open agent terminal",
    "terminal",
  ],
  board: [
    "Write the work as a task, advance its status and link it to a terminal session. When the agent finishes, mark test, review and merge states separately.",
    "Review code changes",
    "git",
  ],
  definition: [
    "Define the project's test, build and run commands. When you accept the preview, the project definition and the selected agent instruction files are updated.",
    "Review files",
    "tools",
  ],
  services: [
    "Start/stop the development server, watch its logs and send requests to the local API. Use the Files and commands screen to run scripts.",
    "Open npm scripts",
    "tools",
  ],
  knowledge: [
    "Edit project notes and shared instructions. Skills are not installed here; go to AI tools to add a skill to a provider.",
    "Add skill",
    "ai-tools",
  ],
  organization: [
    "Link and organize your projects. Linking a project registers it in ArkeLab without moving the source folder.",
    "Back to tasks",
    "board",
  ],
  development: [
    "Develop ArkeLab's own source in a separate worktree, package and test it, and select it as a personal version. The source and the installed package are separate records.",
    "Review source changes",
    "git",
  ],
  usage: [
    "Review the usage reported by the provider and local records. Unmeasured values are not guessed; this screen is not a bill or exact remaining quota.",
    "Back to AI sessions",
    "terminal",
  ],
  profiles: [
    "Create a separate task, preference and personal record profile for each developer. Switching profiles does not change the operating system or provider account.",
    "Open project layout",
    "organization",
  ],
  storage: [
    "Review the space used by local records, see the cleanup plan or take a backup. No file is deleted without accepting the cleanup plan.",
    "Back to profile settings",
    "profiles",
  ],
  integrations: [
    "The project's Jira and GitHub connections and phone access. MCP servers are managed in AI tools.",
    "Add MCP server",
    "ai-tools",
  ],
  workflows: [
    "Order the steps of a repeated job: script, check and human review. A script step uses no model; if you choose an agent step the provider runs.",
    "Save reusable code",
    "templates",
  ],
  scope: [
    "Review which ArkeLab requirements are implemented, which work remains open and the verification limits. This screen does not change access settings.",
    "Edit project instructions",
    "definition",
  ],
  settings: [
    "Change view, provider and local work preferences. Use the AI tools screen for project-specific skills, hooks and MCP.",
    "AI tool settings",
    "ai-tools",
  ],
};
export function ScreenGuide({ view, navigate }) {
  if (view === "legacy-packages" || view === "legacy-tools")
    return (
      <div className="screen-guide">
        <p>{msg("m_d8446f702082d91a")}</p>
        <button
          onClick={() =>
            navigate(view === "legacy-packages" ? "templates" : "tools")
          }
        >
          {msg("m_17706077f7d3529f")}
        </button>
      </div>
    );
  const guide = guides[view];
  if (!guide) return null;
  return (
    <div className="screen-guide">
      <p>{guide[0]}</p>
      <button onClick={() => navigate(guide[2])}>{guide[1]}</button>
    </div>
  );
}
