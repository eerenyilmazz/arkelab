// @ts-nocheck
// Pure rules for JSON migrations: safe keys, JSON pointers and the reviewed JSON operations. Moved verbatim from migrations.cjs.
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

module.exports = { hash, forbidden, safe, transformJson };
