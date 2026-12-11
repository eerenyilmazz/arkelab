# ArkeLab plugins

Documents and skills can be added here. Plugins are **off** by default; turn on what you want ArkeLab-wide or per project (a plugin you added yourself is on for you automatically), turn it off, or pick all plugins of an author at once (Ready-made tools screen).

## Folder layout

```
plugins/<author>/<plugin>/manifest.json
plugins/<author>/<plugin>/<file>.md
```

`<author>` is the ArkeLab username (lowercase letters, digits, hyphens, 3–24 characters).

## manifest.json

| Field | Required | Rule |
|---|---|---|
| `schema` | yes | `1` |
| `id` | yes | Same as the folder name, 2–30 characters |
| `name` | yes | 2–60 characters |
| `author` | yes | Same as the author folder name |
| `type` | yes | `doc`, `skill`, `hook` or `mcp` |
| `summary` | yes | What it does, 10–200 characters |
| `pros` | yes | Pros, 20–400 characters |
| `cons` | yes | Cons, 20–400 characters |
| `file` | yes | The content file in the plugin folder (at most 60000 characters) |
| `trigger` | yes | **When to call it**, a concrete situation (10–200 characters). For `always` it is the instruction itself that always applies |
| `mode` | no | `on-demand` (default): only called on its `trigger`. `always`: enters the context in every session; only for behavior rules like reply format or coding style, cannot be a hook or MCP |
| `link` | no | **For size**: a GitHub link instead of copying the skill/document content. `{ "repo", "ref", "path", "sha256" | "digest" }`; `ref` is a 40-character commit. `sha256` for a single file, `digest` for a **folder (multi-file skill package)**; `path` may be a folder. A folder package has at most 200 files, 2 MB per file, 6 MB total; each file is verified with its Git blob digest, symbolic links and path escapes are refused. A linked plugin has no content file, only the manifest. Not usable for hooks and MCP |
| `runs` | yes for hook and mcp | What it runs, 20–400 characters, a single line |
| `hook` | hook only | `{ "event", "matcher"?, "command" }`; event: PreToolUse, PostToolUse, UserPromptSubmit, SessionStart, Stop |
| `mcp` | mcp only | `{ "command", "args"? }` (at most 10 arguments). `env` and secret values cannot be written |

A broken manifest only disables that plugin; the app and other plugins are not affected, and a warning appears on screen.

## Three ways to add

1. **File (repo):** put a manifest + content in this folder; off by default.
2. **Manually (screen):** Ready-made tools > "Add new tool" form; saved as a personal tool.
3. **With an agent:** `extension.add`; the same validation and the same list.

In all three the tool shows on the Ready-made tools screen, starts off, goes through the same classification (`mode`, `trigger`) and, when on, its content is written to the project under `.arkelab/tools/<id>/`.

## Linked plugin (GitHub)

Don't put large content in the repo. Give a link pinned to a commit and digest with `link`: the content is downloaded automatically **when a project with the plugin turned on opens and an agent starts**, and is written to the project under `.arkelab/tools/<id>/`. If the digest does not match, the content is refused (a silent upstream change cannot alter the agent instruction). The "GitHub link" option on the screen resolves the branch/tag to a commit and computes the digest itself.

## Classification

When adding a new plugin ask: is this a behavior rule valid in every session (`always`), or a skill/document needed for a specific job (`on-demand`)? Most should be `on-demand`; `always` takes context space in every session. A vague `trigger` like "always" or "in every job" is refused. The agent only calls the plugin when its trigger happens and does not load or read it for other work.

## Hooks and MCP

These run commands. The command is written explicitly in the manifest and shown on screen. Turning one on does not run it by itself: in the **Apply files** plan you see the before/after diff for `.claude/settings.local.json` (hook) and `.mcp.json` (MCP); it is written if you approve. Turning it off removes only the plugin's own command; your own hooks and servers stay.

## What happens when it is on

When a plugin is on it is added to the project's `arkelab-scope.md` under `## Active tool rules`: `always` ones under "Always applies", others under "Call when needed" in the form "trigger → name (author), file: path". The content is not loaded into the context; the agent reads the file when the trigger happens.

## Changing an existing record (`target`)

New roles, templates and add-on packages are not plugins. If you want to change an existing role/template/add-on package without editing it, write a `type: doc` (or `skill`) plugin with `target: {"kind": "role|template|addon", "id": "<record id>"}`. `summary`, `pros`, `cons` and `trigger` are required. The agent adds it itself with `extension_add` and prepares it with `extension_share`.
