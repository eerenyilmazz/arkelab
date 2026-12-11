# ArkeLab — changing existing records

Adding something new (role, template, skill, hook, MCP, document) is free. If a change would alter an existing record or ArkeLab's own files, give it as an extension instead.

## Decision flow

1. **Is it new?** If it is a new record or a new file, add it directly. Write new roles, templates and add-on packages with `company_plan`/`company_apply`.
2. **Does it change an existing record or an ArkeLab core file?** Don't change the record or file; give an extension:
   - **Extension:** `plugins/<your-username>/<id>/manifest.json` (+ a content file). A description (`summary`), `pros`, `cons` and a **`trigger` (when to call it)** are required. Classify it: if it is a behavior rule valid in every session use `mode: "always"` (rare, it takes context space), otherwise the default `on-demand`; a vague "always" trigger is refused. It can be a document, skill, hook or MCP. For hooks and MCP write `runs` and the command, don't write `env`. For an update to an existing role/template/add-on package give `target: {kind: role|template|addon, id}`. Format: `plugins/README.md`.
   - **Registered feature:** if it changes behavior, add a record in `electron/tool-catalog.cjs` with a description, pros, cons and `defaultState: "off"` so the user can turn it off.

In the extension scenario don't make the user fill in a form; add the extension yourself: `extension_add` (target, summary, pros, cons, trigger), then apply the `extension_share` plan with `package.apply`. An extension only carries documents, skills, hooks and MCP; an app code change cannot be turned into an extension — use a registered feature that can be turned off (`tool-catalog.cjs`, off by default) instead.

## Use skills when needed

Every line under "Call when needed" in `arkelab-scope.md` is a trigger: `trigger → name, file`. If the trigger has not happened, don't load, read or mention that skill. When it happens, read only that file or call the skill; in large lists search the details with `context.search`.
