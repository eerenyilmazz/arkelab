const { createHash } = require('node:crypto');
const hash = value => createHash('sha256').update(value).digest('hex');
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
function safe(value, depth = 0) {
  if (depth > 20) throw Error('Migration data is too deep');
  if (value && typeof value === 'object') for (const key of Object.keys(value)) {
    if (forbidden.has(key)) throw Error('Unsafe JSON key');
    safe(value[key], depth + 1);
  }
}
function pointer(root, text) {
  if (typeof text !== 'string' || !text.startsWith('/') || text.length > 500 || /~(?![01])/u.test(text)) throw Error('A valid JSON pointer is required');
  const keys = text.slice(1).split('/').map(key => key.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (keys.some(key => !key || forbidden.has(key))) throw Error('Unsafe JSON pointer');
  let parent = root;
  for (const key of keys.slice(0, -1)) {
    if (!parent || Array.isArray(parent) || typeof parent !== 'object' || !Object.hasOwn(parent, key)) throw Error('JSON parent path not found');
    parent = parent[key];
  }
  if (!parent || Array.isArray(parent) || typeof parent !== 'object') throw Error('The JSON operation must target an object field');
  return { parent, key: keys.at(-1) };
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function transformJson(content, operations) {
  const data = JSON.parse(content); safe(data);
  for (const op of operations) {
    if (!op || Object.keys(op).some(key => !['op','path','to','expected','value'].includes(key))) throw Error('Unknown JSON operation field');
    const { parent, key } = pointer(data, op.path), exists = Object.hasOwn(parent, key);
    if (op.op === 'add') {
      if (exists) throw Error(op.path + ' already exists; the personal value is kept');
      if (!Object.hasOwn(op, 'value')) throw Error('A value to add is required');
      parent[key] = op.value;
    } else {
      if (!exists || !Object.hasOwn(op, 'expected') || !equal(parent[key], op.expected)) throw Error(op.path + ' does not match the expected old value');
      if (op.op === 'assert') continue;
      if (op.op === 'set') {
        if (!Object.hasOwn(op, 'value')) throw Error('A new value is required');
        parent[key] = op.value;
      } else if (op.op === 'remove') delete parent[key];
      else if (op.op === 'rename') {
        const target = pointer(data, op.to);
        if (Object.hasOwn(target.parent, target.key) || (op.to + '/').startsWith(op.path + '/')) throw Error('The move target exists or is inside the source field');
        target.parent[target.key] = parent[key]; delete parent[key];
      } else throw Error('Unsupported JSON operation');
    }
  }
  const indent = content.match(/^([ \t]+)\S/m)?.[1] || '  ';
  return JSON.stringify(data, null, indent) + (content.endsWith('\n') ? '\n' : '');
}
module.exports = {
  migrationPlan(projectId, input) {
    if (typeof input === 'string' && Buffer.byteLength(input) > 64000) throw Error('The manifest must be within the 64KB limit');
    const raw = typeof input === 'string' ? JSON.parse(input) : input;
    if (!raw || Buffer.byteLength(JSON.stringify(raw)) > 64000) throw Error('The manifest must be within the 64KB limit');
    safe(raw);
    if (raw.format !== 'arkelab-migration' || raw.schema !== 1 || !/^[a-z][a-z0-9.-]{0,79}$/.test(raw.id || '') || !/^\d+\.\d+\.\d+$/.test(raw.version || '') || !Array.isArray(raw.files) || !raw.files.length || raw.files.length > 20 || Object.keys(raw).some(key => !['format','schema','id','version','files'].includes(key))) throw Error('Migration manifest not supported; only schema 1 file operations are accepted');
    const ledgerPath = 'arkelab.migrations.json', ledgerFile = this.fileOptional(projectId, ledgerPath);
    const ledger = ledgerFile.content === null ? { format: 'arkelab-migrations', schema: 1, entries: {} } : JSON.parse(ledgerFile.content);
    safe(ledger);
    if (ledger.format !== 'arkelab-migrations' || ledger.schema !== 1 || !ledger.entries || Array.isArray(ledger.entries) || typeof ledger.entries !== 'object') throw Error('Invalid migration version record');
    const key = raw.id + '@' + raw.version, manifestHash = hash(JSON.stringify(raw));
    const previous = ledger.entries[key];
    if (previous) {
      if (previous.manifestHash !== manifestHash) throw Error('The content of the same migration version cannot be changed');
      if (!Array.isArray(previous.files) || previous.files.some(file => this.fileOptional(projectId, file.path).hash !== file.hash)) throw Error('There is a personal change after the migration; it is not reapplied');
      return this.filesPlan(projectId, [{ path: ledgerPath, after: ledgerFile.content, expectedHash: ledgerFile.hash }], { kind: 'migration', id: raw.id, version: raw.version, model: false, idempotent: true });
    }
    const files = raw.files.map(file => {
      if (!file || file.path === ledgerPath || !['json', 'text'].includes(file.adapter) || !Array.isArray(file.operations) || !file.operations.length || file.operations.length > 50 || Object.keys(file).some(key => !['path','adapter','operations'].includes(key))) throw Error('Invalid migration file');
      const before = this.fileRead(projectId, file.path);
      let after = before.content;
      if (file.adapter === 'json') {
        if (!file.path.endsWith('.json')) throw Error('The JSON adapter requires a .json file');
        after = transformJson(after, file.operations);
      } else for (const op of file.operations) {
        if (!op || Object.keys(op).some(key => !['op','from','to','count'].includes(key))) throw Error('Unknown text operation field');
        if (op.op !== 'replace' || typeof op.from !== 'string' || !op.from || typeof op.to !== 'string' || !Number.isInteger(op.count) || op.count < 1 || op.count > 1000 || after.split(op.from).length - 1 !== op.count) throw Error('A text transform requires the exact old text and match count');
        if (Buffer.byteLength(after) + op.count * (Buffer.byteLength(op.to) - Buffer.byteLength(op.from)) > 256000) throw Error('The text transform exceeds the 256KB output limit');
        after = after.split(op.from).join(op.to);
      }
      return { path: file.path, after, expectedHash: before.hash };
    });
    ledger.entries[key] = { manifestHash, files: files.map(file => ({ path: file.path, hash: hash(file.after) })) };
    files.push({ path: ledgerPath, after: JSON.stringify(ledger, null, 2) + '\n', expectedHash: ledgerFile.hash });
    return this.filesPlan(projectId, files, { kind: 'migration', id: raw.id, version: raw.version, manifestHash, model: false });
  },
  dependencyPlan(projectId, name, from, to, section = 'dependencies') {
    if (!['dependencies','devDependencies','peerDependencies','optionalDependencies'].includes(section) || typeof name !== 'string' || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(name) || forbidden.has(name) || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(to || '') || typeof from !== 'string') throw Error('A dependency name and an exact target version are required');
    const file = this.fileRead(projectId, 'package.json'), data = JSON.parse(file.content); safe(data);
    if (!data[section] || !Object.hasOwn(data[section], name) || data[section][name] !== from) throw Error('The dependency\'s current version changed');
    data[section][name] = to;
    return this.filesPlan(projectId, [{ path: 'package.json', after: JSON.stringify(data, null, file.content.match(/^([ \t]+)\S/m)?.[1] || '  ') + '\n', expectedHash: file.hash }], { kind: 'dependency', name, from, to, model: false, installs: false });
  },
};
