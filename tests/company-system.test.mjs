import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const company = require('../electron/company-system.cjs');
const service = () => ({
  data: { projects: [{ id: 'p1', name: 'Project' }] },
  project(id) { const value = this.data.projects.find(item => item.id === id); if (!value) throw Error('Project not found'); return value; },
  save() { return this.data; },
});
const apply = (s, input) => { const plan = company.plan(s, input); company.apply(s, plan.id, plan.hash); return plan; };

test('nested templates, role models and project team produce a scoped brief', () => {
  const s = service();
  const catalog = company.catalog(s);
  assert.equal(company.index(s).roles[0].rules, undefined);
  assert.equal(company.record(s, 'role', 'decision-maker').models.codex.model, 'gpt-6-astra');
  assert.equal(catalog.roles.find(role => role.id === 'decision-maker').models.codex.model, 'gpt-6-astra');
  const child = apply(s, { kind: 'template', values: { name: 'E-commerce', parentId: 'software', purpose: 'Product sales', deliverables: 'Payment test', suggestedRoleIds: ['frontend-developer'], resources: { skills: ['shop-skill', 'debugging'], hooks: [], workflows: [] } } }).after;
  const addon = apply(s, { kind: 'addon', values: { name: 'Payment', purpose: 'Payment flow', resources: { skills: [], hooks: [], workflows: ['payment-check'] } } }).after;
  apply(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: [child.id, 'web-presentation'], components: [{name:'Customer app',templateId:'mobile'},{name:'Courier app',templateId:'mobile'}], roleIds: ['frontend-developer'], addonIds: [addon.id], notes: 'Card tests' } });
  const brief = company.brief(s, 'p1');
  assert.ok(brief.team.roleIds.includes('project-manager'));
  assert.match(brief.roles.find(role => role.id === 'project-manager').rules, /company_dispatch/);
  assert.deepEqual(brief.templates.map(item => item.id), ['software', child.id, 'web', 'web-presentation', 'mobile']);
  assert.equal(brief.templates.filter(item => item.id === 'software').length, 1);
  assert.equal(brief.components.length, 2);
  assert.deepEqual(brief.resources.skills, ['shop-skill', 'debugging']);
  assert.equal(s.data.projectTools.p1.debugging, 'on');
  assert.deepEqual(brief.resources.workflows, ['payment-check']);
  assert.match(company.markdown(s, 'p1'), /Card tests/);
});

test('stale plans, template cycles and deleting assigned roles are rejected', () => {
  const s = service(); company.catalog(s);
  const plan = company.plan(s, { kind: 'role', values: { name: 'New role', purpose: 'Test' } });
  apply(s, { kind: 'company', values: { name: 'New company', purpose: 'New purpose', rules: '' } });
  assert.equal(company.catalog(s).name, 'ArkeLab');
  assert.throws(() => company.apply(s, plan.id, plan.hash), /changed/);
  assert.throws(() => company.plan(s, { kind: 'template', values: { id: 'software', name: 'Software', parentId: 'desktop-product' } }), /cycle/);
  apply(s, { kind: 'project-team', values: { projectId: 'p1', roleIds: ['decision-maker'] } });
  assert.throws(() => company.plan(s, { kind: 'role', action: 'remove', values: { id: 'decision-maker' } }), /is used/);
});

test('agent project setup requires an inspected plan and keeps multiple product parts', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'arke-company-plan-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const s = service(); s.data.projects = [];
  s.addProject = target => { const project = { id: 'created', path: target, workspaceId: 'development', name: path.basename(target) }; s.data.projects.push(project); return project; };
  const input = { mode: 'attach', folder, name: 'Multi-channel product', purpose: 'Web panel and mobile app', selection: { components: [{ name: 'Panel', templateId: 'web-panel' }, { name: 'Mobile', templateId: 'mobile' }], roleIds: ['frontend-developer', 'backend-developer'] } };
  const plan = company.projectPlan(s, input);
  assert.equal(s.data.projects.length, 0);
  assert.throws(() => company.projectApply(s, plan.id, 'wrong'), /plan/);
  const created = company.projectApply(s, plan.id, plan.hash);
  assert.equal(created.team.components.length, 2);
  assert.equal(s.data.scopeNotes['project:created'].purpose, input.purpose);
  assert.throws(() => company.projectApply(s, plan.id, plan.hash), /plan/);
});

test('project suggestion can combine web and mobile parts without reading full rules', () => {
  const result = company.suggest(service(), 'Web panel, showcase site and mobile app');
  assert.deepEqual(result.components.map(item => item.templateId), ['web-panel', 'web-presentation', 'mobile']);
  assert.ok(result.roleIds.includes('frontend-developer'));
  assert.ok(result.roleIds.includes('project-manager'));
});

test('existing company gains missing starter rules without replacing edited rules', () => {
  const s = service();
  const catalog = company.catalog(s);
  catalog.roleCatalogVersion = 2;
  catalog.templateCatalogVersion = 1;
  catalog.roles.find(role => role.id === 'frontend-developer').rules = '';
  catalog.roles.find(role => role.id === 'backend-developer').rules = 'The user\'s custom rule';
  catalog.templates.find(item => item.id === 'web').rules = '';
  catalog.templates.find(item => item.id === 'mobile').rules = 'Custom mobile rule';
  company.catalog(s);
  assert.match(catalog.roles.find(role => role.id === 'frontend-developer').rules, /access|keyboard/i);
  assert.equal(catalog.roles.find(role => role.id === 'backend-developer').rules, 'The user\'s custom rule');
  assert.match(catalog.templates.find(item => item.id === 'web').rules, /accessibility/i);
  assert.equal(catalog.templates.find(item => item.id === 'mobile').rules, 'Custom mobile rule');
});

test('md documents stay separate: prompt lists names, record reads one, bad names are rejected', () => {
  const s = service(); company.catalog(s);
  const role = company.catalog(s).roles[0];
  apply(s, { kind: 'role', values: { ...role, docs: [{ name: 'guvenlik.md', content: 'Protect secrets' }, { name: 'test.md', content: 'Run the test' }] } });
  apply(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: [], roleIds: [role.id], addonIds: [], components: [] } });
  assert.match(company.markdown(s, 'p1'), /\[md: guvenlik\.md, test\.md\]/);
  assert.doesNotMatch(company.markdown(s, 'p1'), /Protect secrets/);
  assert.deepEqual(company.record(s, 'role', role.id).docs.map(doc => doc.name), ['guvenlik.md', 'test.md']);
  assert.equal(company.record(s, 'role', role.id, 'GUVENLIK.md').content, 'Protect secrets');
  assert.throws(() => company.plan(s, { kind: 'role', values: { ...role, docs: [{ name: 'a.txt', content: '' }] } }), /\.md/);
  assert.throws(() => company.plan(s, { kind: 'role', values: { ...role, docs: [{ name: 'a.md' }, { name: 'A.md' }] } }), /unique/);
});

test('child template hides parent md, same-named md is reported, oversize prompt names what was dropped, history records changes', () => {
  const s = service(); company.catalog(s);
  const base = company.catalog(s).templates.find(item => !item.parentId);
  apply(s, { kind: 'template', values: { ...base, docs: [{ name: 'rule.md', content: 'x' }, { name: 'shared.md', content: 'x' }] } });
  const child = company.catalog(s).templates.find(item => item.parentId === base.id);
  apply(s, { kind: 'template', values: { ...child, docs: [{ name: 'shared.md', content: 'y' }], hides: ['rule.md'] } });
  apply(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: [child.id], roleIds: [], addonIds: [], components: [] } });
  const brief = company.brief(s, 'p1');
  assert.deepEqual(brief.templates.find(item => item.id === base.id).docs.map(doc => doc.name), ['shared.md']);
  assert.deepEqual(brief.conflicts.map(item => item.name), ['shared.md']);
  apply(s, { kind: 'company', values: { purpose: '', rules: 'k'.repeat(4000), docs: [] } });
  apply(s, { kind: 'template', values: { ...base, rules: 'z'.repeat(2000) } });
  const text = company.markdown(s, 'p1');
  assert.ok(text.length <= 5000);
  assert.match(text, /Warning[\s\S]*character limit/);
  assert.ok(company.brief(s, 'p1').prompt.omitted.length > 0);
  assert.equal(company.catalog(s).history[0].kind, 'template');
}, );

test('starter md files, role-narrowed lists, tiers, role boundaries, review dates, usage and eval scores', () => {
  const s = service(); company.catalog(s);
  const cat = company.catalog(s);
  assert.ok(cat.templates.find(item => item.id === 'web').docs.some(file => file.name === 'web-checklist.md'));
  const qa = cat.roles.find(item => item.id === 'qa-security'), fe = cat.roles.find(item => item.id === 'frontend-developer');
  apply(s, { kind: 'role', values: { ...qa, doesNot: 'Does not change production code', handoff: 'backend-developer does the fix', evals: [{ task: 'Test the sign-in form', criteria: 'Has reproducible steps' }] } });
  const web = cat.templates.find(item => item.id === 'web');
  apply(s, { kind: 'template', values: { ...web, docs: [
    { id: web.docs[0].id, name: 'qa-only.md', content: 'qa note', roles: ['qa-security'], when: 'while writing tests', tier: 'task' },
    { name: 'kisa.md', content: 'ALWAYS APPLIES', tier: 'always' },
    { name: 'ref.md', content: 'ref', tier: 'reference' },
  ] } });
  apply(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: ['web'], roleIds: ['qa-security', 'frontend-developer'], addonIds: [], components: [] } });
  assert.match(company.markdown(s, 'p1', 'qa-security'), /qa-only\.md \(while writing tests\)/);
  assert.doesNotMatch(company.markdown(s, 'p1', 'frontend-developer'), /qa-only\.md/);
  assert.match(company.markdown(s, 'p1'), /qa-only\.md \(while writing tests\) \[qa-security\]/);
  assert.match(company.markdown(s, 'p1'), /ALWAYS APPLIES/);
  assert.match(company.markdown(s, 'p1'), /Reference md: ref\.md/);
  assert.match(company.markdown(s, 'p1'), /doesn't: Does not change production code \| hands-off: backend-developer does the fix/);
  const saved = company.catalog(s).templates.find(item => item.id === 'web').docs.find(file => file.name === 'qa-only.md');
  assert.ok(saved.reviewedAt);
  const read = company.record(s, 'template', 'web', 'qa-only.md');
  assert.equal(read.content, 'qa note');
  assert.equal(company.usage(s).docReads[saved.id], 1);
  const task = company.catalog(s).roles.find(item => item.id === 'qa-security').evals[0];
  const log = company.scoreEval(s, { roleId: 'qa-security', evalId: task.id, score: 4, note: 'iyi' }, 'burak');
  assert.equal(log[0].roleVersion, company.catalog(s).roles.find(item => item.id === 'qa-security').version);
  assert.throws(() => company.scoreEval(s, { roleId: 'qa-security', evalId: task.id, score: 9 }), /score/);
  s.data.sessions = [{ id: 'x', roleId: 'qa-security' }]; s.data.usage = [{ sessionId: 'x', quality: 'measured', input: 10, output: 5 }, { sessionId: 'x', quality: 'estimated', input: 99, output: 99 }];
  assert.deepEqual(company.usage(s).roles['qa-security'], { input: 10, output: 5, sessions: 1 });
});

test('manager review reports measured numbers and derived gaps; PM carries the setup guide', () => {
  const s = service(); company.catalog(s);
  assert.ok(!company.catalog(s).roles.some(role => role.id === 'setup-manager'));
  assert.ok(company.catalog(s).roles.find(role => role.id === 'project-manager').docs.some(file => file.name === 'setup-task.md'));
  assert.ok(company.catalog(s).roles.find(role => role.id === 'project-manager').docs.some(file => file.name === 'manager-duty.md'));
  apply(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: ['web'], roleIds: ['qa-security'], addonIds: [], components: [] } });
  const report = company.review(s, 'p1');
  assert.equal(report.distribution, 'auto');
  assert.deepEqual(report.roles.map(role => role.id).sort(), ['project-manager', 'qa-security']);
  assert.ok(report.gaps.some(line => /Test and security specialist: no sample tasks/.test(line)));
  assert.ok(report.gaps.some(line => /Web: suggested role is not in the team \(frontend-developer\)/.test(line)));
  assert.equal(report.roles.find(role => role.id === 'qa-security').tokens, null);
  assert.equal(report.prompt.limit, 5000);
});

test('a project without templates tells its PM to run setup; the launcher role is dropped from old catalogs', () => {
  const s = service();
  company.catalog(s);
  s.data.company.roles.push({ id: 'setup-manager', name: 'x', purpose: '', rules: '', resources: { skills: [], hooks: [], workflows: [] }, models: { codex: { model: 'm', effort: 'high' }, claude: { model: 'm', effort: 'high' } }, version: 1 });
  s.data.company.roleCatalogVersion = 4;
  const cat = company.catalog(s);
  assert.ok(!cat.roles.some(role => role.id === 'setup-manager'));
  apply(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: [], roleIds: [], addonIds: [], components: [] } });
  assert.match(company.markdown(s, 'p1'), /## Setup pending/);
  apply(s, { kind: 'project-team', values: { projectId: 'p1', templateIds: ['web'], roleIds: [], addonIds: [], components: [] } });
  assert.doesNotMatch(company.markdown(s, 'p1'), /## Setup pending/);
});
