// One-time AST migration plus repeatable catalog validation. Never rewrites data, IPC keys or commands.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from '@babel/parser';
const catalogFile = 'src/locales/en.json';
const catalog = fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile, 'utf8')) : {};
const write = process.argv.includes('--write');
const attributes = new Set(['aria-label', 'title', 'placeholder', 'alt']);
function jsxText(text) {
  const lines = text.split(/\r\n|\n|\r/); let last = 0;
  lines.forEach((line, i) => { if (/[^ \t]/.test(line)) last = i; });
  return lines.map((line, i) => {
    line = line.replace(/\t/g, ' ');
    if (i !== 0) line = line.replace(/^ +/, '');
    if (i !== lines.length - 1) line = line.replace(/ +$/, '');
    return line ? line + (i !== last ? ' ' : '') : '';
  }).join('');
}
let changed = 0;
const pendingWrites = [];
function jsxFiles(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'locales' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) jsxFiles(full, found);
    else if (entry.name.endsWith('.jsx')) found.push(full);
  }
  return found;
}
for (const file of jsxFiles('src')) {
  const source = fs.readFileSync(file, 'utf8');
  const tree = parse(source, { sourceType: 'module', plugins: ['jsx'] }), edits = [];
  function replace(node, text, braces, params = '') {
    if (!/\p{L}/u.test(text)) return;
    const id = 'm_' + createHash('sha256').update(text).digest('hex').slice(0, 16);
    catalog[id] = text;
    edits.push({ start: node.start, end: node.end, text: `${braces ? '{' : ''}msg(${JSON.stringify(id)}${params})${braces ? '}' : ''}` });
  }
  function expression(node) {
    if (!node) return;
    if (node.type === 'StringLiteral') replace(node, node.value, false);
    else if (node.type === 'TemplateLiteral') {
      const text = node.quasis.map((part, i) => part.value.cooked + (i < node.expressions.length ? `{value${i}}` : '')).join('');
      const params = node.expressions.map((part, i) => `value${i}: (${source.slice(part.start, part.end)})`).join(', ');
      replace(node, text, false, params ? `, { ${params} }` : '');
    }
    else if (node.type === 'ConditionalExpression') { expression(node.consequent); expression(node.alternate); }
    else if (node.type === 'LogicalExpression' || (node.type === 'BinaryExpression' && node.operator === '+')) { expression(node.left); expression(node.right); }
  }
  function visit(node, parent) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee?.name === 'msg') {
      if (node.arguments[0]?.type !== 'StringLiteral' || !Object.hasOwn(catalog, node.arguments[0].value)) throw Error(`${file}: unknown UI catalog message`);
      if (parent?.type === 'BinaryExpression' && parent.operator !== '+') throw Error(`${file}: UI message used as protocol/enum comparison`);
    }
    if (node.type === 'JSXText') replace(node, jsxText(node.value), true);
    else if (node.type === 'JSXAttribute' && attributes.has(node.name.name) && node.value?.type === 'StringLiteral') replace(node.value, node.value.value, true);
    else if (node.type === 'JSXAttribute' && attributes.has(node.name.name) && node.value?.type === 'JSXExpressionContainer') expression(node.value.expression);
    else if (node.type === 'JSXExpressionContainer' && parent?.type !== 'JSXAttribute') expression(node.expression);
    else if (node.type === 'VariableDeclarator' && ['nav','statuses'].includes(node.id?.name)) {
      if (node.init?.type === 'ArrayExpression') for (const row of node.init.elements) if (row?.type === 'ArrayExpression' && row.elements[1]?.type === 'StringLiteral') replace(row.elements[1], row.elements[1].value, false);
      if (node.init?.type === 'ObjectExpression') for (const property of node.init.properties) if (property.value?.type === 'StringLiteral') replace(property.value, property.value.value, false);
    }
    for (const [key, value] of Object.entries(node)) if (!['loc','extra','comments','tokens'].includes(key)) {
      if (Array.isArray(value)) value.forEach(child => visit(child, node));
      else if (value && typeof value === 'object') visit(value, node);
    }
  }
  visit(tree, null);
  const unique = [...new Map(edits.map(edit => [edit.start, edit])).values()].sort((a,b) => b.start - a.start);
  if (unique.length && !write) throw Error(`${file}: ${unique.length} UI texts are outside the catalog; npm run i18n:extract`);
  if (write && unique.length) {
    let output = source;
    for (const edit of unique) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
    if (!source.includes('i18n.mjs')) {
      const relative = path.relative(path.dirname(file), path.join('src', 'i18n.mjs')).replaceAll('\\', '/');
      const specifier = relative.startsWith('.') ? relative : `./${relative}`;
      output = `import { msg } from '${specifier}';\n` + output;
    }
    pendingWrites.push([file, output]); changed += unique.length;
  }
}
if (write) { fs.mkdirSync(path.dirname(catalogFile), { recursive: true }); fs.writeFileSync(catalogFile, JSON.stringify(Object.fromEntries(Object.entries(catalog).sort()), null, 2) + '\n'); }
for (const [file, output] of pendingWrites) fs.writeFileSync(file, output);
console.log(`UI messages: ${Object.keys(catalog).length}; migrated: ${changed}`);
