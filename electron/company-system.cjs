const { createHash, randomUUID } = require('node:crypto');

// Editable starting recommendations; provider availability is checked when a session starts.
const defaults = [
  ['project-manager', 'Project manager (PM)', 'Dispatches work to specialist roles, collects status and presents decisions to the user', 'gpt-6-astra', 'high', 'claude-opus-5', 'high'],
  ['decision-maker', 'Product and architecture lead', 'Architecture decisions, scope and risk', 'gpt-6-astra', 'high', 'claude-opus-5', 'high'],
  ['researcher', 'Researcher', 'Sourced research and comparison', 'gpt-6.1-sol', 'medium', 'claude-sonnet-5', 'medium'],
  ['ui-ux-engineer', 'UI/UX designer', 'Interaction, accessibility and visual system', 'gpt-6.1-sol', 'high', 'claude-sonnet-5', 'high'],
  ['frontend-developer', 'Frontend developer', 'Web and mobile UI implementation', 'gpt-6.1-sol', 'medium', 'claude-sonnet-5', 'medium'],
  ['backend-developer', 'Backend developer', 'Services, APIs and data processing', 'gpt-6.1-sol', 'high', 'claude-sonnet-5', 'high'],
  ['qa-security', 'Test and security specialist', 'Regression, security review and quality evidence', 'gpt-6-astra', 'high', 'claude-opus-5', 'high'],
  ['code-reviewer', 'Code reviewer', 'Independently reviews changes when asked and reports findings to the PM', 'gpt-6-astra', 'high', 'claude-opus-5', 'high'],
  ['security-reviewer', 'Security reviewer', 'Reviews security risk and abuse scenarios when asked', 'gpt-6-astra', 'high', 'claude-opus-5', 'high'],
  ['devops-cloud', 'DevOps specialist', 'CI, containers and runtime environment', 'gpt-6.1-sol', 'high', 'claude-sonnet-5', 'high'],
  ['technical-writer', 'Technical writer', 'Documentation from verified code', 'gpt-6-luna', 'medium', 'claude-sonnet-5', 'low'],
  ['data-engineer', 'Data engineer', 'Data schema, pipelines and quality', 'gpt-6.1-sol', 'high', 'claude-sonnet-5', 'high'],
];
const roleRules = {
  'project-manager': 'Clarify the user\'s goal; split the work only among the specialist roles linked to this project and route it with company_dispatch. Check each specialist\'s live status with company_sessions; specialists report results to the PM with company_report. Present results to the user briefly and with evidence. Don\'t start review or security checks automatically at every step; send a separate task to the relevant role when the user asks. Present options to the user for findings; dispatch the fix when the user directs it. Don\'t make the user\'s review and release decisions for them.',
  'decision-maker': 'Compare the product goal, scope and technical options. Explain the assumptions and risks that affect the decision; present hard-to-reverse decisions to the user. Leave the implementation task to the right specialist role.',
  'researcher': 'State the sources and their dates. Separate verified information from inference; don\'t hide uncertainty. Report findings to the PM with short decision options.',
  'ui-ux-engineer': 'Review the user\'s task and the existing design system. Check accessibility, interaction, empty/error states and narrow screens. Make the suggestion concrete with implementable screen changes.',
  'frontend-developer': 'Use the existing components and design system. Complete state, error, keyboard and narrow-screen behavior. Verify the change with the appropriate UI test and build.',
  'backend-developer': 'Keep the API contract, data validation and authorization boundaries. Consider backward compatibility; verify the change with the related service tests.',
  'qa-security': 'Produce reproducible test scenarios and evidence for the requested scope. Don\'t start a security or review loop by yourself; report findings to the PM.',
  'code-reviewer': 'Review the code diff only when the PM or the user explicitly asks. Don\'t change files or publish. Report findings to the PM with severity, file/line and verification evidence; the user makes the final fix decision.',
  'security-reviewer': 'Do a security review only when the PM or the user explicitly asks. Don\'t change files or publish. Report the concrete risk, impact, reproduction and suggested fix to the PM; the user makes the final fix decision.',
  'devops-cloud': 'Make deployment and runtime environment changes repeatable. Protect secrets and permissions; state the rollback path and health check.',
  'technical-writer': 'Write from real code and verified product behavior. Give steps in a runnable order; don\'t describe uncertain or not-yet-built behavior as done.',
  'data-engineer': 'Record the data source, schema and transformation assumptions. Evaluate quality, rollback and privacy effects; verify with sample data.',
};
const templateRules = {
  software: 'The product purpose, acceptance criteria and maintenance ownership should be clear. Changes should be verified with appropriate tests and short documentation.',
  web: 'Think about the browser, narrow screens and keyboard use together. Check performance and accessibility effects while making the change.',
  'web-panel': 'Keep frequently used tasks quickly accessible. Make loading, empty, error and permission states visible.',
  'web-presentation': 'The offer and the next step should be clear on the first screen. Content should be readable, links meaningful and the page should open fast.',
  'web-commerce': 'Show the price and the operation result clearly in the product, cart and payment flow. Verify payment and personal data changes separately.',
  mobile: 'Account for touch targets, small screens, connection loss and platform permissions. Check accessibility at real device sizes.',
  game: 'Define the core game loop and player feedback. Verify the target device\'s performance and save behavior.',
  'game-mobile': 'Prioritize touch controls, short sessions and device performance.',
  'game-pc': 'Support keyboard/mouse or controller input and different window sizes.',
  'game-idle': 'Define offline progress, time calculation and reward balance with measurable rules.',
  'game-hyper-casual': 'The mechanic should be clear in the first seconds; aim for a short repeat loop and low device load.',
  'desktop-product': 'Manage local files, operating system permissions and the window lifecycle explicitly. Verify the update and rollback path.',
};
const defaultRole = ([id, name, purpose, codex, codexEffort, claude, claudeEffort]) => ({ id, name, purpose, rules: roleRules[id] || '', resources: { skills: [], hooks: [], workflows: [] }, models: { codex: { model: codex, effort: codexEffort }, claude: { model: claude, effort: claudeEffort } }, version: 1 });
const defaultTemplate = (id, name, parentId, suggestedRoleIds = []) => ({ id, name, parentId, purpose: '', rules: templateRules[id] || '', deliverables: '', suggestedRoleIds, resources: { skills: [], hooks: [], workflows: [] }, version: 1 });

// The author of new records is the signed-in user; without a session the record stays personal and is not shared.
let currentAuthor = () => null;
const setAuthor = fn => { currentAuthor = fn; };
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const label = (value, field = 'Ad') => {
  if (typeof value !== 'string' || !value.trim() || value.length > 80) throw Error(`${field} must be 1–80 characters`);
  return value.trim();
};
const note = (value, field = 'Description', limit = 6000) => {
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw Error(`${field} is invalid`);
  return value.trim();
};
const ids = (value, field) => {
  if (!Array.isArray(value) || value.length > 40 || value.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_.:@/-]{1,120}$/.test(id)) || new Set(value).size !== value.length) throw Error(`${field} is invalid`);
  return value;
};
// Separate md documents per record; prompts list only their names, agents read one via company_record.
// tier: always = content inlined in the prompt (keep it short), task = listed with a "read when" hint, reference = listed by name only.
const DOC_TIERS = ['always', 'task', 'reference'];
const docs = (value, current = []) => {
  if (!Array.isArray(value) || value.length > 30) throw Error('Documents are invalid');
  const names = new Set();
  return value.map(item => {
    const name = label(item?.name, 'Document name');
    if (!/^[^\\/:*?"<>|]+\.md$/i.test(name) || names.has(name.toLowerCase())) throw Error('Document name must be unique and end with .md');
    names.add(name.toLowerCase());
    const old = typeof item.id === 'string' ? current.find(entry => entry.id === item.id) : null;
    const content = note(item.content || '', 'Document content', 20000), tier = item.tier || 'task';
    if (!DOC_TIERS.includes(tier)) throw Error('Invalid document class');
    // Review date moves when the content changes or the owner confirms it ("reviewed"); otherwise it stays.
    const reviewedAt = !old || old.content !== content || item.reviewed === true ? Date.now() : old.reviewedAt || null;
    return { id: old?.id || randomUUID(), name, content, tier, roles: ids(item.roles || [], 'Document roles'), when: note(item.when || '', 'When it is read', 200), owner: note(item.owner || '', 'Document owner', 80), reviewedAt };
  });
};
const docNames = item => (item.docs || []).map(doc => doc.name).join(', ');
const evals = (value, current = []) => {
  if (!Array.isArray(value) || value.length > 10) throw Error('Sample tasks are invalid');
  return value.map(item => ({ id: typeof item?.id === 'string' && current.some(old => old.id === item.id) ? item.id : randomUUID(), task: note(item?.task || '', 'Sample task', 500), criteria: note(item?.criteria || '', 'Success criterion', 500) })).filter(item => item.task);
};
const clip = (text, size) => text.length > size ? text.slice(0, size - 1) + '…' : text;
const resources = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['skills', 'hooks', 'workflows'].includes(key))) throw Error('Resource links are invalid');
  return Object.fromEntries(['skills', 'hooks', 'workflows'].map(key => [key, ids(value[key] || [], key)]));
};
const models = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['codex', 'claude'].includes(key))) throw Error('Invalid role model selection');
  return Object.fromEntries(['codex', 'claude'].map(provider => {
    const route = value[provider];
    if (!route || typeof route.model !== 'string' || !/^[a-zA-Z0-9_.:/-]{1,100}$/.test(route.model) || !['low', 'medium', 'high', 'xhigh', 'max'].includes(route.effort)) throw Error(`${provider} model or reasoning level is invalid`);
    return [provider, { model: route.model, effort: route.effort }];
  }));
};
function catalog(s) {
  s.data.company ||= { name: 'ArkeLab', purpose: '', rules: '', roleCatalogVersion: 5, templateCatalogVersion: 2, roles: defaults.map(defaultRole), templates: [
    defaultTemplate('software', 'Software', null, ['decision-maker', 'frontend-developer', 'backend-developer', 'qa-security']),
    defaultTemplate('web', 'Web', 'software', ['frontend-developer', 'backend-developer', 'qa-security']),
    defaultTemplate('web-panel', 'Web panel', 'web', ['ui-ux-engineer', 'frontend-developer', 'backend-developer', 'qa-security']),
    defaultTemplate('web-presentation', 'Showcase site', 'web', ['ui-ux-engineer', 'frontend-developer', 'qa-security']),
    defaultTemplate('web-commerce', 'E-commerce', 'web', ['ui-ux-engineer', 'frontend-developer', 'backend-developer', 'qa-security', 'devops-cloud']),
    defaultTemplate('mobile', 'Mobile app', 'software', ['ui-ux-engineer', 'frontend-developer', 'backend-developer', 'qa-security']),
    defaultTemplate('game', 'Game', 'software', ['decision-maker', 'frontend-developer', 'qa-security']),
    defaultTemplate('game-mobile', 'Mobile game', 'game'),
    defaultTemplate('game-pc', 'PC oyunu', 'game'),
    defaultTemplate('game-idle', 'Idle game', 'game-mobile'),
    defaultTemplate('game-hyper-casual', 'Hyper casual game', 'game-mobile'),
    { ...defaultTemplate('desktop-product', 'Desktop product', 'software', ['decision-maker', 'frontend-developer', 'backend-developer', 'qa-security']), purpose: 'Local desktop application' },
  ], addons: [], projectTeams: {} };
  s.data.company.name = 'ArkeLab';
  let migrated = false;
  if (!s.data.company.roles.some(role => role.id === 'project-manager')) { s.data.company.roles.unshift(defaultRole(defaults[0])); migrated = true; }
  if ((s.data.company.roleCatalogVersion || 0) < 2) {
    for (const id of ['code-reviewer', 'security-reviewer']) if (!s.data.company.roles.some(role => role.id === id)) s.data.company.roles.push(defaultRole(defaults.find(item => item[0] === id)));
    s.data.company.roleCatalogVersion = 2;
    migrated = true;
  }
  if ((s.data.company.roleCatalogVersion || 0) < 3) {
    for (const role of s.data.company.roles) if (!role.rules?.trim() && roleRules[role.id]) role.rules = roleRules[role.id];
    s.data.company.roleCatalogVersion = 3;
    migrated = true;
  }
  if ((s.data.company.templateCatalogVersion || 0) < 2) {
    for (const template of s.data.company.templates) if (!template.rules?.trim() && templateRules[template.id]) template.rules = templateRules[template.id];
    s.data.company.templateCatalogVersion = 2;
    migrated = true;
  }
  if ((s.data.company.roleCatalogVersion || 0) < 5) {
    // The PM now does project setup itself, so the separate launcher role is dropped unless a project still uses it.
    const inUse = Object.values(s.data.company.projectTeams).some(team => team.roleIds?.includes('setup-manager'));
    if (!inUse) s.data.company.roles = s.data.company.roles.filter(role => role.id !== 'setup-manager');
    s.data.company.roleCatalogVersion = 5;
    migrated = true;
  }
  if ((s.data.company.docsCatalogVersion || 0) < 2) {
    const starter = require('./company-starter-docs.cjs');
    for (const [kind, list] of [['template', s.data.company.templates], ['role', s.data.company.roles]]) for (const item of list) for (const file of starter[kind][item.id] || []) {
      item.docs ||= [];
      if (!item.docs.some(entry => entry.name.toLowerCase() === file.name.toLowerCase())) item.docs.push({ id: randomUUID(), ...file, reviewedAt: Date.now() });
    }
    s.data.company.docsCatalogVersion = 2;
    migrated = true;
  }
  for (const team of Object.values(s.data.company.projectTeams)) if (!team.roleIds.includes('project-manager')) { team.roleIds.unshift('project-manager'); migrated = true; }
  if (migrated) s.save();
  return s.data.company;
}
function templateChain(company, templateId) {
  const chain = [], seen = new Set();
  let id = templateId;
  while (id) {
    if (seen.has(id)) throw Error('Template cycle');
    seen.add(id);
    const item = company.templates.find(entry => entry.id === id);
    if (!item) throw Error('Parent template not found');
    chain.unshift(item);
    id = item.parentId;
  }
  return chain;
}
function selection(s, values) {
  const company = catalog(s), roleIds = ids(['project-manager', ...(values?.roleIds || []).filter(id => id !== 'project-manager')], 'Roles'), addonIds = ids(values?.addonIds || [], 'Add-on packages');
  const templateIds = ids(values?.templateIds || (values?.templateId ? [values.templateId] : []), 'Templates');
  for (const templateId of templateIds) templateChain(company, templateId);
  const components = values?.components || [];
  if (!Array.isArray(components) || components.length > 30) throw Error('Product parts are invalid');
  const parts = components.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('Product part is invalid');
    const name = label(item.name, 'Product part name');
    if (!item.templateId) throw Error('Product part template required');
    templateChain(company, item.templateId);
    return { name, templateId: item.templateId };
  });
  if (new Set(parts.map(item => item.name.toLocaleLowerCase('tr'))).size !== parts.length) throw Error('Product part names must be unique');
  if (roleIds.some(id => !company.roles.some(role => role.id === id)) || addonIds.some(id => !company.addons.some(addon => addon.id === id))) throw Error('The selected role or add-on package was not found');
  return { templateIds, components: parts, roleIds, addonIds };
}
function suggest(s, description) {
  const company = catalog(s), source = note(description || '', 'Project definition', 1500).toLocaleLowerCase('tr');
  if (!source) throw Error('A project definition is required for a suggestion');
  const matches = (words) => words.some(word => source.includes(word));
  const templateIds = [], components = [];
  const add = (id, name) => { if (name) components.push({ name, templateId: id }); else if (!templateIds.includes(id)) templateIds.push(id); };
  if (matches(['web panel', 'admin panel', 'dashboard'])) add('web-panel', 'Web panel');
  if (matches(['landing', 'showcase', 'corporate site', 'storefront'])) add('web-presentation', 'Showcase site');
  if (matches(['e-commerce', 'e commerce', 'store', 'commerce'])) add('web-commerce', 'E-commerce');
  if (matches(['mobile app', 'mobile app', 'ios', 'android'])) add('mobile', 'Mobile app');
  if (matches(['idle game', 'idle game'])) add('game-idle', 'Idle game');
  else if (matches(['hyper casual', 'hyper-casual'])) add('game-hyper-casual', 'Hyper casual game');
  else if (matches(['mobile game', 'mobile game'])) add('game-mobile', 'Mobile game');
  else if (matches(['pc game', 'computer game'])) add('game-pc', 'PC oyunu');
  if (!components.length) add(matches(['desktop', 'desktop', 'electron']) ? 'desktop-product' : matches(['game', 'game']) ? 'game' : matches(['mobile', 'mobile']) ? 'mobile' : 'web');
  const available = id => company.templates.some(item => item.id === id);
  const proposedTemplates = templateIds.filter(available), proposedComponents = components.filter(item => available(item.templateId));
  const roleIds = [...new Set(['project-manager', 'code-reviewer', 'security-reviewer', ...[...proposedTemplates, ...proposedComponents.map(item => item.templateId)].flatMap(id => templateChain(company, id).flatMap(item => item.suggestedRoleIds))])];
  return { templateIds: proposedTemplates, components: proposedComponents, roleIds, addonIds: [], reason: 'A starter suggestion based on the product types in the definition. You can change it before saving.' };
}
const folderName = value => value.toLocaleLowerCase('tr').replaceAll('ı', 'i').replaceAll('ğ', 'g').replaceAll('ü', 'u').replaceAll('ş', 's').replaceAll('ö', 'o').replaceAll('ç', 'c').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'project';
function createProject(s, parent, name) {
  const path = require('node:path'), fs = require('node:fs');
  const display = label(name, 'Project name'), root = fs.realpathSync(parent);
  if (!fs.statSync(root).isDirectory()) throw Error('Parent folder not found');
  const target = path.join(root, folderName(display));
  fs.mkdirSync(target);
  try {
    fs.writeFileSync(path.join(target, 'README.md'), `# ${display}\n\nArkeLab project. Template, team and resource links are managed in the ArkeLab company catalog.\n`, { flag: 'wx' });
    fs.writeFileSync(path.join(target, 'arkelab.project.json'), JSON.stringify({ schema: 1, name: display, companyManaged: true }, null, 2), { flag: 'wx' });
    return s.addProject(target);
  } catch (error) {
    throw Error('Could not complete the project files; the created folder was kept for review: ' + error.message);
  }
}
function projectPlan(s, input) {
  const path = require('node:path'), fs = require('node:fs');
  if (!input || !['attach', 'create'].includes(input.mode)) throw Error('Invalid project setup mode');
  const name = label(input.name, 'Project name'), purpose = note(input.purpose || '', 'Project purpose', 1500);
  const team = selection(s, input.selection || {});
  if (typeof input.folder !== 'string' || !path.isAbsolute(input.folder)) throw Error('An absolute folder path is required');
  const folder = fs.realpathSync(input.folder);
  if (!fs.statSync(folder).isDirectory()) throw Error('Project folder not found');
  const target = input.mode === 'create' ? path.join(folder, folderName(name)) : folder;
  if (input.mode === 'create' && fs.existsSync(target)) throw Error('Project folder already exists');
  else if (s.data.projects.some(project => project.path.toLocaleLowerCase() === folder.toLocaleLowerCase())) throw Error('Project already added');
  const plan = { id: randomUUID(), mode: input.mode, folder, target, name, purpose, team, createdAt: Date.now(), baseHash: digest(catalog(s)) };
  s._companyProjectPlans ||= new Map(); s._companyProjectPlans.set(plan.id, plan);
  return { id: plan.id, hash: digest(plan), before: null, after: { mode: plan.mode, path: plan.target, name, purpose, ...team } };
}
function projectApply(s, id, hash) {
  const fs = require('node:fs'), plan = s._companyProjectPlans?.get(id);
  if (!plan || digest(plan) !== hash || Date.now() - plan.createdAt > 15 * 60 * 1000) throw Error('No project plan or it has expired');
  if (digest(catalog(s)) !== plan.baseHash) throw Error('The company catalog changed; prepare the plan again');
  if (fs.realpathSync(plan.folder) !== plan.folder || plan.mode === 'create' && fs.existsSync(plan.target)) throw Error('The project location changed; refresh the plan');
  if (plan.mode === 'attach' && s.data.projects.some(project => project.path.toLocaleLowerCase() === plan.folder.toLocaleLowerCase())) throw Error('Project already added');
  const project = plan.mode === 'create' ? createProject(s, plan.folder, plan.name) : s.addProject(plan.folder);
  project.name = plan.name;
  require('./scope-notes.cjs').save(s, 'project', project.id, { purpose: plan.purpose, rules: '' });
  const teamPlan = module.exports.plan(s, { kind: 'project-team', values: { projectId: project.id, ...plan.team } });
  module.exports.apply(s, teamPlan.id, teamPlan.hash);
  s._companyProjectPlans.delete(id);
  return { created: project, team: catalog(s).projectTeams[project.id] };
}
function validate(s, input) {
  const company = catalog(s), kind = input?.kind, action = input?.action || 'save', values = input?.values;
  if (!['company', 'role', 'template', 'addon', 'project-team'].includes(kind) || !['save', 'remove'].includes(action) || !values || typeof values !== 'object' || Array.isArray(values)) throw Error('Invalid company plan');
  if (kind === 'company') {
    if (action !== 'save') throw Error('A company record cannot be deleted');
    return { name: 'ArkeLab', purpose: note(values.purpose || '', 'Purpose', 1500), rules: note(values.rules || '', 'Rules'), docs: docs(values.docs ?? company.docs ?? [], company.docs) };
  }
  if (kind === 'project-team') {
    const projectId = values.projectId;
    s.project(projectId);
    if (action === 'remove') return { projectId };
    const distribution = values.distribution ?? company.projectTeams[projectId]?.distribution ?? 'auto';
    if (!require('./provider-routing.cjs').MODES.includes(distribution)) throw Error('Invalid dispatch mode');
    return { projectId, ...selection(s, values), distribution, notes: note(values.notes || '', 'Project team note', 3000) };
  }
  const list = kind === 'role' ? company.roles : kind === 'template' ? company.templates : company.addons;
  const current = values.id ? list.find(item => item.id === values.id) : null;
  if (values.id && !current) throw Error('Record not found');
  // A record added by someone else is not changed; an update is suggested as an extension.
  if (current?.author && current.author !== currentAuthor()) throw Error(`This record was added by ${current.author} ; don't change it; add it as an extension: extension_add {manifest:{type:'doc', target:{kind, id:'${current.id}'}, summary, trigger, pros, cons, file}, content}, then extension_share and publish ("Suggest an extension" in the UI).`);
  if (action === 'remove') {
    if (!current) throw Error('Record not found');
    if (kind === 'template' && company.templates.some(item => item.parentId === current.id)) throw Error('Move the child templates first');
    if (kind === 'template' && Object.values(company.projectTeams).some(team => (team.templateIds || (team.templateId ? [team.templateId] : [])).includes(current.id) || team.components?.some(part => part.templateId === current.id)) || kind === 'role' && Object.values(company.projectTeams).some(team => team.roleIds.includes(current.id)) || kind === 'addon' && Object.values(company.projectTeams).some(team => team.addonIds.includes(current.id))) throw Error('The record is used in a project');
    return { id: current.id };
  }
  const record = { id: current?.id || randomUUID(), name: label(values.name), purpose: note(values.purpose || '', 'Purpose', 1500), rules: note(values.rules || '', 'Rules'), docs: docs(values.docs ?? current?.docs ?? [], current?.docs), resources: resources(values.resources || {}) };
  if (kind === 'role') {
    record.models = models(values.models || current?.models || defaultRole(defaults.find(item => item[0] === 'frontend-developer')).models);
    record.preferredProvider = values.preferredProvider || current?.preferredProvider || 'codex';
    if (!['codex', 'claude'].includes(record.preferredProvider)) throw Error('Invalid preferred provider');
    // Boundaries keep specialists in their lane: what the role does, what it leaves alone, and who takes over.
    for (const key of ['does', 'doesNot', 'handoff']) record[key] = note(values[key] ?? current?.[key] ?? '', 'Role boundary', 600);
    record.evals = evals(values.evals ?? current?.evals ?? [], current?.evals);
  }
  if (kind === 'template') {
    record.parentId = values.parentId || null;
    if (record.parentId === record.id) throw Error('A template cannot be its own parent');
    if (record.parentId && templateChain(company, record.parentId).some(item => item.id === record.id)) throw Error('Template cycle');
    record.hides = (values.hides ?? current?.hides ?? []).map(name => label(name, 'Hidden md')).slice(0, 30);
    record.deliverables = note(values.deliverables || '', 'Delivery criteria', 3000);
    record.suggestedRoleIds = ids(values.suggestedRoleIds || [], 'Suggested roles');
    if (record.suggestedRoleIds.some(id => !company.roles.some(role => role.id === id))) throw Error('Suggested role not found');
  }
  return record;
}
function plan(s, input) {
  const company = catalog(s), values = validate(s, input);
  const baseHash = digest(company), plan = { id: randomUUID(), kind: input.kind, action: input.action || 'save', values, baseHash, createdAt: Date.now() };
  s._companyPlans ||= new Map();
  s._companyPlans.set(plan.id, plan);
  return { id: plan.id, hash: digest(plan), kind: plan.kind, action: plan.action, before: plan.kind === 'company' ? { name: company.name, purpose: company.purpose, rules: company.rules, docs: company.docs || [] } : plan.kind === 'project-team' ? company.projectTeams[values.projectId] || null : (company[plan.kind === 'role' ? 'roles' : plan.kind === 'template' ? 'templates' : 'addons'] || []).find(item => item.id === values.id) || null, after: plan.action === 'remove' ? null : values };
}
function syncProjectTools(s, projectId, oldManaged = []) {
  const team = catalog(s).projectTeams[projectId];
  const resourceIds = team ? brief(s, projectId).resources : { skills: [], hooks: [] };
  const linked = [...resourceIds.skills, ...resourceIds.hooks];
  const known = linked.filter(toolId => { try { require('./tool-catalog.cjs').entry(toolId, s); return true; } catch { return false; } });
  s.data.projectTools ||= {};
  const states = { ...(s.data.projectTools[projectId] || {}) }, managed = oldManaged.filter(id => known.includes(id));
  for (const id of oldManaged) if (!known.includes(id) && states[id] === 'on') delete states[id];
  for (const id of known) if (states[id] !== 'on') { states[id] = 'on'; managed.push(id); }
  if (Object.keys(states).length) s.data.projectTools[projectId] = states;
  else delete s.data.projectTools[projectId];
  if (team) team.activatedToolIds = [...new Set(managed)];
}
function apply(s, id, hash, actor = null) {
  const plan = s._companyPlans?.get(id);
  if (!plan || digest(plan) !== hash || Date.now() - plan.createdAt > 15 * 60 * 1000) throw Error('No company plan or it has expired');
  const company = catalog(s);
  if (digest(company) !== plan.baseHash) throw Error('The company catalog changed; prepare the plan again');
  const values = plan.values;
  const target = plan.kind === 'company' ? company.name : plan.kind === 'project-team' ? s.data.projects.find(item => item.id === values.projectId)?.name : (company[plan.kind === 'role' ? 'roles' : plan.kind === 'template' ? 'templates' : 'addons'].find(item => item.id === values.id)?.name || values.name);
  // Short audit trail so team members can see who changed shared rules; old content is not kept.
  (company.history ||= []).unshift({ at: Date.now(), by: actor, kind: plan.kind, action: plan.action, name: target || '' });
  company.history.length = Math.min(company.history.length, 100);
  if (plan.kind === 'project-team') s.project(values.projectId);
  if (plan.kind === 'company') Object.assign(company, values);
  else if (plan.kind === 'project-team') {
    const oldManaged = company.projectTeams[values.projectId]?.activatedToolIds || [];
    if (plan.action === 'remove') delete company.projectTeams[values.projectId];
    else company.projectTeams[values.projectId] = values;
    syncProjectTools(s, values.projectId, oldManaged);
  } else {
    const list = company[plan.kind === 'role' ? 'roles' : plan.kind === 'template' ? 'templates' : 'addons'];
    const at = list.findIndex(item => item.id === values.id);
    if (plan.action === 'remove') {
      // A deleted shared record must not come back on the next sync.
      if (list[at].author) (company.removedShared ||= []).push(list[at].id);
      list.splice(at, 1);
    }
    else if (at < 0) list.push({ ...values, version: 1, ...(currentAuthor() ? { author: currentAuthor() } : {}) });
    else list[at] = { ...values, version: list[at].version + 1, ...(list[at].author ? { author: list[at].author } : {}) };
    for (const team of Object.values(company.projectTeams)) if (s.data.projects.some(project => project.id === team.projectId)) syncProjectTools(s, team.projectId, team.activatedToolIds || []);
  }
  s._companyPlans.delete(id);
  s.save();
  return { applied: true, company };
}
const PROMPT_LIMIT = 5000;
function build(s, projectId) {
  const company = catalog(s), project = s.project(projectId), team = company.projectTeams[project.id] || null;
  const selectedTemplates = [...(team?.templateIds || (team?.templateId ? [team.templateId] : [])), ...(team?.components || []).map(part => part.templateId)];
  // A child template can hide named md files of its ancestors (`hides`).
  const hidden = new Map();
  for (const id of selectedTemplates) {
    const chain = templateChain(company, id);
    chain.forEach((item, at) => { for (const name of item.hides || []) for (const parent of chain.slice(0, at)) hidden.set(parent.id, new Set([...(hidden.get(parent.id) || []), name.toLowerCase()])); });
  }
  const templates = [...new Map(selectedTemplates.flatMap(id => templateChain(company, id)).map(item => [item.id, item])).values()]
    .map(item => hidden.has(item.id) ? { ...item, docs: (item.docs || []).filter(doc => !hidden.get(item.id).has(doc.name.toLowerCase())), hiddenDocs: (item.docs || []).filter(doc => hidden.get(item.id).has(doc.name.toLowerCase())).map(doc => doc.name) } : item);
  const addons = team?.addonIds.map(id => company.addons.find(item => item.id === id)).filter(Boolean) || [];
  const roles = team?.roleIds.map(id => company.roles.find(item => item.id === id)).filter(Boolean) || [];
  const active = [...templates, ...addons, ...roles];
  const resourceIds = key => [...new Set(active.flatMap(item => item.resources[key]))];
  // Same md name in company, template or add-on: the agent cannot tell which one wins, so surface it.
  const seen = new Map();
  for (const [source, item] of [['ArkeLab', company], ...templates.map(item => [item.name, item]), ...addons.map(item => [item.name, item])]) for (const doc of item.docs || []) seen.set(doc.name.toLowerCase(), [...(seen.get(doc.name.toLowerCase()) || []), source]);
  const conflicts = [...seen].filter(([, sources]) => sources.length > 1).map(([name, sources]) => ({ name, sources }));
  return { company: { name: company.name, purpose: company.purpose, rules: company.rules, docs: company.docs || [] }, projectId, team, components: team?.components || [], templates, addons, roles, conflicts, resources: { skills: resourceIds('skills'), hooks: resourceIds('hooks'), workflows: resourceIds('workflows') } };
}
function brief(s, projectId) {
  const data = build(s, projectId), { size, omitted } = render(data);
  return { ...data, prompt: { size, limit: PROMPT_LIMIT, omitted } };
}
function markdown(s, projectId, roleId = null) { return render(build(s, projectId), roleId).text; }
function startupRules(s, projectId) {
  const context = build(s, projectId);
  const policy = item => ({ ...item, purpose: '', docs: item.docs.filter(doc => doc.tier === 'always') });
  return render({
    ...context,
    company: policy(context.company),
    templates: context.templates.map(policy),
    addons: context.addons.map(policy),
    roles: [],
    components: [],
    resources: {},
  }).text;
}
// roleId narrows the md lists to files meant for that role (a file with no roles applies to everyone).
function render(data, roleId = null) {
  const lines = item => {
    const mine = (item.docs || []).filter(file => !roleId || !file.roles?.length || file.roles.includes(roleId));
    const line = file => `${file.name}${file.when ? ` (${file.when})` : ''}${!roleId && file.roles?.length ? ` [${file.roles.join('/')}]` : ''}`;
    const task = mine.filter(file => file.tier !== 'always' && file.tier !== 'reference'), ref = mine.filter(file => file.tier === 'reference');
    return [
      ...mine.filter(file => file.tier === 'always').map(file => `#### ${file.name}\n${clip(file.content, 1200)}`),
      task.length ? `Documents (read with company_record doc): ${task.map(line).join('; ')}` : '',
      ref.length ? `Reference md: ${ref.map(file => file.name).join(', ')}` : '',
    ].filter(Boolean).join('\n');
  };
  const listed = lines;
  const parts = [`## Company: ${data.company.name}`, data.company.purpose, data.company.rules, listed(data.company)];
  for (const item of [...data.templates, ...data.addons]) parts.push(`### ${item.name}\n${item.purpose}\n${item.rules}\n${listed(item)}`.trim());
  if (data.components.length) parts.push('## Product parts\n' + data.components.map(item => `- ${item.name}: ${data.templates.find(template => template.id === item.templateId)?.name || item.templateId}`).join('\n'));
  if (data.roles.length) parts.push('## Project agent roles\n' + data.roles.map(role => `- ${role.id}: ${role.name} — ${role.purpose}${role.doesNot ? ` | doesn't: ${clip(role.doesNot, 120)}` : ''}${role.handoff ? ` | hands-off: ${clip(role.handoff, 120)}` : ''}${docNames(role) ? ` [md: ${docNames(role)}]` : ''}`).join('\n') + '\nRead the details of the single role that fits the task with company_record. If ARKELAB_ROLE_ID is set, read that role\'s rules and resources first; call company_brief with roleId for the md list that fits your role.');
  if (!data.templates.length && data.roles.some(role => role.id === 'project-manager')) parts.push('## Setup pending\nThis project has no template. If you are the PM, switch to setup mode: listen to the user\'s work, ask questions, suggest templates/roles/rules/skills and get approval. For the steps read company_record role project-manager doc setup-task.md.');
  if (data.team?.notes) parts.push(data.team.notes);
  const calls = Object.entries(data.resources).filter(([, ids]) => ids.length).map(([key, ids]) => `- ${key}: ${ids.join(', ')}`);
  if (calls.length) parts.push('## Resources to use when needed\n' + calls.join('\n') + '\nFor a workflow, first review the version and steps with routine.list/get; routine.run only works under task and permission conditions.');
  // Drop whole trailing sections instead of cutting mid-sentence, and tell the agent what is missing.
  const full = parts.filter(Boolean), kept = [], omitted = [];
  let size = 0;
  for (const part of full) {
    if (size + part.length + 2 <= PROMPT_LIMIT - 300) { kept.push(part); size += part.length + 2; }
    else omitted.push(part.split('\n')[0].slice(0, 60));
  }
  if (!kept.length && full.length) kept.push(full[0].slice(0, PROMPT_LIMIT - 300));
  if (omitted.length) kept.push(`## Warning\nThe prompt exceeded the ${PROMPT_LIMIT} character limit; left out: ${omitted.join(' | ')}. Use company_record for details.`);
  return { text: kept.join('\n\n'), size: full.join('\n\n').length, omitted };
}
function index(s) {
  const value = catalog(s), entry = item => ({ id: item.id, name: item.name, purpose: item.purpose, version: item.version, ...(item.parentId ? { parentId: item.parentId } : {}) });
  return { name: value.name, roles: value.roles.map(entry), templates: value.templates.map(entry), addons: value.addons.map(entry) };
}
function record(s, kind, id, doc) {
  const value = catalog(s);
  const list = kind === 'role' ? value.roles : kind === 'template' ? value.templates : kind === 'addon' ? value.addons : null;
  const found = kind === 'company' ? value : list?.find(item => item.id === id);
  if (!found) throw Error('Catalog record not found');
  if (doc) {
    const file = (found.docs || []).find(item => item.id === doc || item.name.toLowerCase() === String(doc).toLowerCase());
    if (!file) throw Error('Document not found');
    const reads = (s.data.companyDocReads ||= {}); // kept outside the catalog so counting a read never invalidates pending plans
    reads[file.id] = (reads[file.id] || 0) + 1;
    return { name: file.name, content: file.content };
  }
  const summary = (found.docs || []).map(({ id: docId, name, content, when, tier, roles }) => ({ id: docId, name, size: content.length, when, tier, roles }));
  return kind === 'company' ? { name: value.name, purpose: value.purpose, rules: value.rules, docs: summary } : { ...found, docs: summary };
}
// Manager's view of one project: measured numbers and the gaps they imply. Numbers that were never measured stay null.
function review(s, projectId) {
  const company = catalog(s), data = build(s, projectId), { size, omitted } = render(data), used = usage(s), log = s.data.companyEvalLog || [], now = Date.now();
  const average = list => list.length ? Math.round(list.reduce((sum, item) => sum + item.score, 0) / list.length * 10) / 10 : null;
  const roles = data.roles.map(role => {
    const scores = log.filter(item => item.roleId === role.id);
    return { id: role.id, name: role.name, version: role.version, tokens: used.roles[role.id] || null, docs: (role.docs || []).length, hasBoundaries: !!(role.doesNot || role.handoff), sampleTasks: (role.evals || []).length, scores: { count: scores.length, currentVersionAverage: average(scores.filter(item => item.roleVersion === role.version)), allTimeAverage: average(scores) } };
  });
  const owners = [['ArkeLab', company], ...data.templates.map(item => [item.name, item]), ...data.addons.map(item => [item.name, item]), ...data.roles.map(item => [item.name, item])];
  const staleDocs = owners.flatMap(([source, item]) => (item.docs || []).filter(file => !file.reviewedAt || now - file.reviewedAt > 90 * 86400000).map(file => `${source}/${file.name}`));
  const missingRoles = data.templates.flatMap(template => (template.suggestedRoleIds || []).filter(id => !data.team?.roleIds?.includes(id)).map(id => `${template.name}: suggested role is not in the team (${id})`));
  const gaps = [
    ...roles.filter(role => !role.sampleTasks).map(role => `${role.name}: no sample tasks, quality cannot be measured`),
    ...roles.filter(role => role.sampleTasks && !role.scores.count).map(role => `${role.name}: sample tasks have never been scored`),
    ...roles.filter(role => role.scores.currentVersionAverage !== null && role.scores.currentVersionAverage < 3).map(role => `${role.name}: the current version's average score is low (${role.scores.currentVersionAverage}/5)`),
    ...roles.filter(role => !role.hasBoundaries).map(role => `${role.name}: does/doesn't/hands-off boundary not defined`),
    ...roles.filter(role => !role.docs).map(role => `${role.name}: no md documents`),
    ...missingRoles,
    ...data.conflicts.map(item => `md with the same name: ${item.name} (${item.sources.join(' + ')})`),
    ...omitted.map(item => `Section that doesn't fit the prompt limit: ${item}`),
    ...(staleDocs.length ? [`${staleDocs.length} md not reviewed for more than 90 days`] : []),
  ];
  const tasks = {};
  for (const task of s.data.tasks || []) if (task.projectId === projectId) tasks[task.status || 'unknown'] = (tasks[task.status || 'unknown'] || 0) + 1;
  return {
    project: s.project(projectId).name, distribution: data.team?.distribution || 'auto', templates: data.templates.map(item => item.name), addons: data.addons.map(item => item.name),
    roles, prompt: { size, limit: PROMPT_LIMIT, omitted }, staleDocs, gaps, tasks,
    recentReports: (s.data.companyReports || []).filter(item => item.projectId === projectId).slice(-10),
    note: 'null or empty means not measured; don\'t fill it in with a guess.',
  };
}
// Measured tokens per role (usage rows joined to the session's role) and how often each md was opened.
function usage(s) {
  const roleOf = new Map((s.data.sessions || []).filter(item => item.roleId).map(item => [item.id, item.roleId]));
  const roles = {};
  for (const row of s.data.usage || []) {
    const roleId = roleOf.get(row.sessionId);
    if (!roleId || row.quality !== 'measured') continue;
    const total = roles[roleId] ||= { input: 0, output: 0, sessions: new Set() };
    total.input += row.input || 0; total.output += row.output || 0; total.sessions.add(row.sessionId);
  }
  return { roles: Object.fromEntries(Object.entries(roles).map(([id, total]) => [id, { input: total.input, output: total.output, sessions: total.sessions.size }])), docReads: s.data.companyDocReads || {}, evalLog: s.data.companyEvalLog || [] };
}
// A score is a log entry kept outside the catalog (so it never invalidates pending plans) and skips the plan/preview step; it remembers the role version it judged.
function scoreEval(s, input, actor = null) {
  const company = catalog(s), role = company.roles.find(item => item.id === input?.roleId), task = role?.evals?.find(item => item.id === input?.evalId);
  if (!task || !Number.isInteger(input.score) || input.score < 1 || input.score > 5) throw Error('The score must be 1–5 and the sample task must be saved');
  (s.data.companyEvalLog ||= []).unshift({ at: Date.now(), by: actor, roleId: role.id, evalId: task.id, score: input.score, note: note(input.note || '', 'Not', 300), roleVersion: role.version });
  s.data.companyEvalLog.length = Math.min(s.data.companyEvalLog.length, 300);
  s.save();
  return s.data.companyEvalLog;
}
module.exports = { setAuthor, author: () => currentAuthor(), review, usage, scoreEval, catalog, index, record, plan, apply, brief, markdown, startupRules, templateChain, selection, suggest, createProject, projectPlan, projectApply };
