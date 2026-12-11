import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildLaunchPrompt, buildRoute, PROVIDER_GUIDES, ROLE_PROFILES, roleFileName, roleMarkdown } from '../src/components/synapse/roleProfiles.mjs';

const require = createRequire(import.meta.url);
const providers = require('../electron/providers.cjs');

test('ready roles compose project instructions with role markdown without replacing user rules', () => {
  assert.ok(ROLE_PROFILES.length >= 10);
  assert.equal(new Set(ROLE_PROFILES.map((role) => role.id)).size, ROLE_PROFILES.length);
  const developer = ROLE_PROFILES.find((role) => role.id === 'lead-developer');
  assert.match(roleMarkdown(developer), /user instructions.+always take higher priority/i);
  assert.match(roleMarkdown(developer), /Keep the token budget visible/i);
});

test('router opens one role terminal; PM starts review only on request', () => {
  const role = ROLE_PROFILES.find((item) => item.id === 'qa-security');
  const statuses = [
    { id: 'codex', installed: true, version: '1' },
    { id: 'claude', installed: true, version: '2' },
    { id: 'opencode', installed: false, version: null },
  ];
  const critical = buildRoute(role, statuses, 'quality', 'P0', true);
  const routine = buildRoute(role, statuses, 'economy', 'P2', true);
  assert.equal(critical.steps.length, 1);
  assert.equal(critical.primary.provider, 'codex');
  assert.equal(critical.primary.model, 'gpt-6-astra');
  assert.equal(critical.missing.length, 0);
  assert.equal(routine.steps.length, 1);
  assert.ok(routine.tokenBudget < critical.tokenBudget);
  assert.match(PROVIDER_GUIDES.opencode.installUrl, /^https:\/\/opencode\.ai\//);
  const prompt = buildLaunchPrompt(role, critical.primary.provider, critical);
  assert.doesNotMatch(prompt, /AGENTS\.md|CLAUDE\.md|arkelab-context\.md/);
  assert.match(prompt, /SYNAPSE\.QA-SECURITY\.md/);
  assert.match(prompt, /180,000/);
  const pm = ROLE_PROFILES.find((item) => item.id === 'project-manager');
  assert.match(roleMarkdown(pm), /company\.dispatch/);
  assert.match(roleMarkdown(pm), /Don't start review or security checks automatically at every step/);
});

test('OpenCode is a first-class detected provider with safe native continuation arguments', () => {
  assert.equal(providers.adapters.opencode.resume, true);
  assert.match(providers.launch('opencode').args.join(' '), /(exec|-Command) opencode$/);
  assert.match(providers.launch('opencode', undefined, 'openai\/gpt-6.1-sol').args.join(' '), /opencode --model openai\/gpt-6.1-sol/);
  assert.match(providers.launch('opencode', '').args.join(' '), /opencode --continue/);
  assert.match(providers.launch('opencode', 'session_42').args.join(' '), /opencode --session session_42/);
  assert.throws(() => providers.launch('opencode', '../bad'), /Invalid native session/);
  assert.throws(() => providers.launch('codex', undefined, 'safe; touch bad'), /Invalid model ID/);
});
