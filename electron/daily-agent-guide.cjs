module.exports = `## ArkeLab shared working rules
- Read the arkelab.project.json commands and the company, template and project context in arkelab-scope.md. Open only the role, skill and workflow records needed for the task through the index. The scope is a guide; it is not OS access permission.
- First review the relevant existing workflow/script/template. Start with file name and targeted text searches; read only the needed sections, widen the scope if the findings require it.
- For standard work (verification, pulling for review, handoff, report) check routine.list first; if a ready-made workflow exists call routine.run, don't do the steps yourself. The user runs those that include publish/push. In a new session, if .arkelab/handoff.md exists read it first.
- Before fixing a bug, investigate the cause. Verify the result with checks suited to the change; never present a check that was not run or an unknown result as a success.
- When the user asks, turn repeated work into a parameterized workflow/script and decisions that need expertise into a skill. Keep the user's existing work and instructions.
- Don't put secrets, tokens or local personal state into output or Git.
- The main work surface is the terminal/agent. If the local bridge exists, use tools.list and project.info. CLI: node "$ARKELAB_CLI_PATH" <action> '<JSON>'; PowerShell: node "$env:ARKELAB_CLI_PATH" <action> '<JSON>'. Without the bridge a new ArkeLab agent terminal is needed. Provider/OS approvals are kept.
- Before every development, scan the linked Jira or in-app board with task.check {title}. If there is similar open work, tell the user the item number, status and assignee; don't start new work or code without asking how to proceed. If there is no match, open a record with task.create and claim it with task.claim; if the assignment conflicts don't start working. Use task.transitions and task.transition to advance the status. If Jira is connected Jira is the source, otherwise the local board is. Keep the task number in the work and handoff summary.
- Advance the status of the task you claimed on the board (don't touch someone else's; get transitions with task.transitions): In Progress before code, In Test during tests, In Review once tests pass, Done only when the user accepts, Blocked when stuck (write why with task.comment).
- Manage Jira tasks only with the task.* tools through ArkeLab's verified connection for this project. Verify the site and project key with project.info; if there is no connection, direct the user to connect their own Jira account on the ArkeLab Connections screen. No separate ChatGPT/Atlassian extension is needed.

## Read only for the relevant task
- Error/test failure: arkelab-agent/skills/debugging/SKILL.md (don't read if an equivalent is loaded).
- Creating/editing a skill: the provider's skill-creator; otherwise arkelab-agent/skills/skill-creator/SKILL.md.
- Keeping templates/code: arkelab-agent/references/templates.md (reuse.propose/save/export).
- Creating/fixing/running a workflow: arkelab-agent/references/routines.md.
- Command/server/one-off job: arkelab-agent/references/commands.md (service.plan, recipe.plan, workflow.create).
- Project definition/worktree: arkelab-agent/references/project.md.
- Task/Kanban/column transition: arkelab-agent/references/board.md (move ≠ agent start; no Jira writes).
- Spending/AI settings: arkelab-agent/references/usage.md; turning ready-made skills on and off: arkelab-agent/references/extensions.md. Adding to someone else's area, PR template: arkelab-agent/references/contribution.md.
Pick UI design skills only for design work; don't read skills and references in advance.
`;
