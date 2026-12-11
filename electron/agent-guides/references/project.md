# ArkeLab — project

- Don't add local project paths or personal state files to Git.
- The main work surface is this agent chat. Don't send the user to the Agents, Project settings, Development servers, Development areas, Workflow or Product scope screens; those screens were removed from the main UI, their capabilities are kept in the tools.
- Decide the project commands/work rules yourself. When an update is needed use definition.plan {values:{commands:{start:"dev",test:"test",build:"build"},paths:[],documents:[],doneCriteria:"...",taskSource:"local"},provider:"all"}; leave out scripts that don't really exist. Review the diff and apply it with package.apply. Keep the user's existing rules. Task/Kanban rules: arkelab-agent/references/board.md.

- For your own development copy use development.worktree {branch:"job-name"}. It returns a worktree for this profile. Make later source edits in that path; the token's file tools are bound to the starting project. Don't assume bridge operations move to the worktree automatically without opening it as a separate project/terminal. Don't overwrite the main version.
