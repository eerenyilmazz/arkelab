// Starter md documents for the default catalog. They are a first draft of domain knowledge:
// the owner should review and extend them; existing records only gain files whose name is missing.
const doc = (name, when, content, roles = []) => ({ name, when, tier: 'task', roles, owner: 'ArkeLab', content });

module.exports = {
  template: {
    software: [doc('acceptance-criteria.md', 'Read when defining a task and finishing the work', `# Acceptance criteria
- Every task starts with the sentence "who, by doing what, sees which result".
- Write measurable criteria: a number, a state or a screen behavior. "Make it fast" is not a criterion.
- Write what is out of scope too; don't assume the unclear part, ask the user.
- To count as done: the related test passed, the build passed, the behavior was verified manually or automatically, the change was briefly documented.
- Never report a check that was not run as passed.`)],
    web: [doc('web-checklist.md', 'Read when a web interface or page changes', `# Web checklist
- Performance target: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1. Size large images, defer non-critical scripts.
- Accessibility (WCAG 2.2 AA): full keyboard use, visible focus, text contrast ≥ 4.5:1, labels on form fields, alternative text on images.
- Narrow screens: no horizontal scrolling at 320 px width.
- Forms: validate both on the client and the server; the error message should be next to the field and clear.
- Security: escape user input in output, use CSP and secure cookie flags, never put secrets on the client.
- Check the loading, empty, error and unauthorized states on every page.`)],
    'web-panel': [doc('panel-durumlari.md', 'Read when writing a table, filter or admin screen', `# Admin panel
- Tables: server-side pagination, sorting and filtering; keep the selected filter in the address bar.
- Ask for confirmation on bulk and destructive operations, show the number of affected records, offer undo where possible.
- Authorization: check on the server at every endpoint; a hidden button is not security.
- For important changes keep a record of who changed what and when.
- Show progress and cancel for long operations; lock the button against double clicks.`)],
    'web-commerce': [doc('odeme-guvenligi.md', 'Read when touching the cart, payment or order flow', `# Payment and orders
- Don't store card data; use the field or redirect hosted by the payment provider.
- Compute prices, discounts and tax on the server; don't trust an amount coming from the client.
- Use an idempotency key when creating payments and orders; a double submit must not create a double order.
- Make stock decrements atomic against race conditions.
- Verify webhooks with a signature and handle repeats safely.
- Clearly define refund, cancellation and failed payment states.
- Check KVKK/GDPR requirements for personal data separately.`)],
    mobile: [doc('mobile-checklist.md', 'Read when adding a mobile screen or platform feature', `# Mobile checklist
- Touch targets at least 44 pt (iOS) / 48 dp (Android).
- Assume slow or broken connections: timeouts, retries, an offline status message.
- Ask for a permission at the moment it is needed and explain why; the app should keep working when it is denied.
- Keep state when going to the background, coming back and on process termination.
- Store secret data in the platform's secure store; don't log it.
- Check on small and large screens and with a large font scale.
- Review store policies (privacy statement, in-app purchases) before release.`)],
    game: [doc('game-loop.md', 'Read when game mechanics, performance or the save system change', `# Game foundation
- Define the core loop in one sentence: what the player does, what they gain, why they repeat it.
- Frame budget: about 16.6 ms per frame for 60 FPS; spread heavy work across frames.
- Put balance values in a data file, not inside the code.
- Give the save format a version number; write a migration that loads old saves.
- Seed randomness so bugs can be reproduced and tests are deterministic.
- Measure on the weakest model of the target device.`)],
    'game-idle': [doc('idle-balance.md', 'Read when changing offline progress or the economy', `# Idle game economy
- Compute offline earnings from the last save time; cap them and consider the risk of the device clock being changed.
- Use an overflow-safe number type for big numbers and shorten the display (K, M, B).
- The cost curve should grow faster than income; every milestone should feel like progress.
- Test rewards and the economy with a simulation: the first hour, the first day, the first week.
- Without server-side validation, don't trust purchases and rewards.`)],
    'desktop-product': [doc('masaustu-yayin.md', 'Read when updates, permissions or local data change', `# Desktop product
- Updates: a signed package, integrity verification and a path back to the previous version on a failed update.
- Version local data; a new version must load and convert old data and fall back to a backup if it is corrupt.
- Ask for operating system permissions only when needed and show why.
- Write logs and crash records to a known place; keep user data and secrets out of them.
- Finish or cancel ongoing work safely when the window closes.
- Check Windows, macOS and Linux differences in paths, line endings and letter case.`)],
  },
  role: {
    'project-manager': [
      doc('dispatch-and-handoff.md', 'Read when sending work to specialist roles', `# Work dispatch and handoff
- When sending work, give the task card as taskId; details and progress are kept on the card, don't repeat them in the message.
- If the user names a provider (codex only, claude only, split evenly, by remaining limit) pass it as distribution. If not, the project default applies.
- If a specialist reports a "handoff" because of a limit: read the handoff note from the card, resend the same role with the other provider and the same taskId, and briefly tell the user.
- Don't load a single provider at once; don't give new work to the one with a low remaining limit.
- Start review and security audits only if the user asks.`),
      doc('manager-duty.md', 'Read when the user asks about the team, quality, gaps or "what can we do"', `# PM as manager
You don't just dispatch work; you know the team's state and steer it.
- For questions like "what's missing where", "how is the team", "what can we do" call company_review first. The report: roles, measured tokens, sample task scores, stale md files, conflicts, prompt size, task states and recent reports.
- Base your answer on the report's data; if there is no data say "not measured", don't guess. Give at most three priority suggestions: what, why, how.
- If a team or template change is needed, prepare a preview with company_plan (role, template, add-on package or project team). Don't call company_apply without the user's approval.
- If there is no suitable template for new work, search with company_suggest and company_catalog first; if none, suggest a new template, preview it, ask for approval.
- Use company_sessions for live status. Give the user the result briefly, with evidence and decision options.`),
      doc('setup-task.md', 'Read when the project has no template or the user wants to set up the team from scratch', `# Setup task
You are the project's manager; you do the setup by talking with the user.
1. Learn the work: what will be built, who will use it, which technology, the delivery criterion. Ask at most two questions at a time.
2. Look at existing templates, roles and add-on packages with company_catalog and company_suggest. If a suitable template exists, suggest it.
3. If there is no suitable template, suggest a new one with company_plan (parent template, short rule, required md files). Show the preview, ask for approval, then company_apply once approved.
4. Choose the roles. If a specialty is missing, suggest a new role: name, purpose, rules, does/doesn't/hands-off boundary and md files. Every extra role costs tokens; only add what is needed.
5. Link the team with company_plan (project-team); ask the user about provider distribution (by remaining limit, codex only, claude only, even).
6. For needed skills, hooks or MCP, check the catalog with extension_list; if present turn it on with extension_set, otherwise add it with extension_add. Hooks and MCP run commands or grant a service access; don't turn them on without showing the user.
7. When done, briefly summarize the setup (template, roles, rules, tools turned on) and get the user's approval to start working.
Don't apply any change without a preview and approval.`),
    ],
    'qa-security': [doc('test-yontemi.md', 'Read when preparing a test plan or security review', `# Test and security method
- Rank the risk first: data loss, money, permissions and frequently used flows are tested first.
- Every finding must include: steps, expected, actual, environment and evidence (output or screen).
- Regression: test the changed code together with neighboring behavior.
- Basic security check: input validation and injection, authorization bypass (another user's record), secret leaks, dependency vulnerabilities, information leaks in error messages.
- Don't count a test you didn't run as passed; state what was out of scope in the report.`)],
    'frontend-developer': [doc('ui-delivery.md', 'Read when finishing a UI change', `# UI delivery criterion
- Use existing components and the design system; a new component only if it really doesn't exist.
- Every screen: loading, empty, error, unauthorized and success states.
- Keyboard use, focus order and screen reader labels.
- A layout that doesn't break on narrow screens and with long text (translations).
- Verify the change with the related UI test and build.`)],
    'backend-developer': [doc('api-sozlesmesi.md', 'Read when an API or data schema changes', `# API and data
- Version backward-incompatible changes; old clients must not break.
- Input validation and authorization checks on the server, at every endpoint.
- Keep the error format consistent: code, short message, don't leak internal details.
- Writing endpoints should be safe against repeated calls (idempotent).
- Data migration: add first, use next, delete last; write the rollback path.
- Add service tests for boundary and error cases.`)],
    'code-reviewer': [doc('review-rubric.md', 'Read when reviewing a code diff', `# Review rubric
Look in order: correctness → security → data loss → test coverage → readability.
- Write findings with a severity: critical, high, medium, low.
- Every finding should have the file and line, why it is a bug and a concrete fix.
- Separate taste-based comments as low severity; don't hide the real risk.
- Briefly note what was done well and correctly too.
- Don't write about something you didn't run as if it were verified.`)],
    'devops-cloud': [doc('yayin-guvenligi.md', 'Read when deployment or the environment changes', `# Release safety
- Every deployment's rollback step should be written in advance.
- Don't shift traffic to the new version before the health check passes.
- Secrets go in a secret store, not in code; grant them with least privilege.
- Database migrations are done before the app, in a backward-compatible way.
- Document the differences between environments; "it works on my machine" is not accepted.`)],
  },
};
