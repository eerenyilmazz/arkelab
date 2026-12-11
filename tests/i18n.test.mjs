import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator, number, dateTime, locale } from '../src/i18n.mjs';
test('catalog interpolation preserves literal data, fallback and unknown measurements without HTML interpretation', () => {
  const translate=createTranslator({greet:'{name} · {count}'},{unknown:'Unknown'});
  assert.equal(translate('greet',{name:'<script>Zürich</script>',count:0}),'<script>Zürich</script> · 0');
  assert.equal(translate('unknown'),'Unknown');assert.throws(()=>translate('absent'),/Unknown/);
  assert.equal(translate('greet',{name:'{count}',count:9}),'{count} · 9');
  assert.equal(locale,'en-US');assert.equal(number(1234.5),'1,234.5');assert.match(dateTime('2026-10-20T12:00:00Z'),/2026/);
});
