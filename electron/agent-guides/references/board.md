# ArkeLab — board / tasks

Read only for task/Kanban work. Moving a card (`task.move`) does not start an agent.

## Agent work order
- Shortcut: `task.start {title}` (or `task.start {id}` for an existing card) scans, creates, claims and moves to In Progress in one call; on similar work or an assignment conflict it stops and returns the reason. The separate steps below apply the same rules.
- Run `task.check {title}` before every job. If Jira is connected it syncs live; otherwise it scans the local board. If a similar open record exists, tell the user its key, status and assignee and ask how to proceed.
- If there is no match, use `task.create {title}` and then `task.claim {id}`. Don't start work on a task assigned to someone else.
- To advance, use `task.transition {id,status}`: on a Jira card it picks the Jira transition matching the status name and writes it to Jira (if there is no match it returns the options; then get a planId with `task.transitions {id}` and use `task.transition {id,planId,transitionId}`). `task.move` follows the same path on a Jira card. On a local card `task.transition {id,status}` is enough. Keep the task key in the handoff summary.

## CLI / MCP
- `tasks.list` (optional `status`), `task.get`, `task.create`, `task.move`, `task.update`, `task.comment`
- `task.get` returns the last run summary (`id`, `status`, `finishedAt`)
- On a Jira card, `task.update` writes description, labels, priority and due date to Jira first (if that fails nothing changes locally either); `task.comment` also writes the comment to Jira on a Jira card. Other fields stay local. Use only `task.move` for status

## Columns
`todo` → `triage` → `ready` → `in_progress` → `in_review` / `in_test` → `done`
Side paths: `blocked`, `cancelled`. Transitions are enforced by the services state machine; an invalid transition errors.

## Fields
- Card: key, issueType (`task|bug|story|epic`), priority, assignee, storyPoints, labels, source
- New issue: title, description, type, assignee, dueAt, destination status, sprintId/sprintName
- Detail: comments, roles `{developer,tester,pm}`, due, sprint, SP, links, effortMinutes
- DoD flags: `agentFinished`, `testsPassed`, `humanReviewed`, `merged` — a `done` transition is refused if `testsPassed`/`humanReviewed` is explicitly `false`

## Jira / mixed
- `taskSource: local` is the default; `mixed` or `jira` when using Jira
- A `source === jira` card has no local `task.move`; transitions go through the UI/outbox
- `jira.*` write tools are not opened to agents

## Comment / status
- Comment: `task.comment` `{id, text, author?}` or the UI
- Status only through whitelisted transitions; move ≠ run/recipe/agent start
- After claiming a task, write a short plan with `task.comment` before starting code: steps, files to touch, tests.
- Add the card key (e.g. `PROJ-12`) to every commit message; ArkeLab comments the commit SHA on the card and moves work that reaches the main branch to In Review. Only the user moves it to Done.
