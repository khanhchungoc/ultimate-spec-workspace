import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customizationRules, findColor, mapSyntaxColors, parseJsonc, syntaxCss } from '../src/syntaxTheme.ts';

const rules = [
  { scope: 'keyword', settings: { foreground: '#111111' } },
  { scope: ['keyword.control', 'storage.type'], settings: { foreground: '#222222' } },
  { scope: 'string, comment', settings: { foreground: '#333333' } },
  { scope: 'comment', settings: { foreground: '#444444' } },
  { scope: 'source.js entity.name.tag', settings: { foreground: '#999999' } },
  { scope: 'entity.name.function', settings: { foreground: 'red' } },
];

test('longest selector wins, later rule wins ties', () => {
  assert.equal(findColor(rules, 'keyword.control'), '#222222');
  assert.equal(findColor(rules, 'keyword.operator'), '#111111');
  assert.equal(findColor(rules, 'comment'), '#444444');
  assert.equal(findColor(rules, 'keywordx'), undefined);
});

test('descendant selectors and non-hex colours are ignored', () => {
  assert.equal(findColor(rules, 'entity.name.tag'), undefined);
  assert.equal(findColor(rules, 'entity.name.function'), undefined);
});

test('mapSyntaxColors uses probe order and omits missing categories', () => {
  const vars = mapSyntaxColors(rules);
  assert.equal(vars['--sb-ide-syn-keyword'], '#222222');
  assert.equal(vars['--sb-ide-syn-string'], '#333333');
  assert.equal(vars['--sb-ide-syn-comment'], '#444444');
  assert.equal('--sb-ide-syn-func' in vars, false);
});

test('syntaxCss only emits valid colours for known variables', () => {
  const css = syntaxCss({ '--sb-ide-syn-keyword': '#abc', '--sb-ide-syn-string': 'red;}x{', '--evil': '#fff' });
  assert.equal(css, '.sb-root:not([data-theme-source="user"]){--sb-ide-syn-keyword:#abc;}');
  assert.equal(syntaxCss({}), '');
});

test('parseJsonc handles comments and trailing commas but keeps strings', () => {
  const v = parseJsonc('{\n // c\n "a": "x//y", /* b */ "b": [1,2,],\n}') as { a: string; b: number[] };
  assert.equal(v.a, 'x//y');
  assert.deepEqual(v.b, [1, 2]);
  assert.equal(parseJsonc('{bad'), null);
});

test('customizationRules reads simple keys, textMateRules and the per-theme block', () => {
  const out = customizationRules(
    { comments: '#111111', textMateRules: [{ scope: 'string', settings: { foreground: '#222222' } }], '[Dark]': { keywords: '#333333' } },
    'Dark'
  );
  assert.equal(findColor(out, 'comment'), '#111111');
  assert.equal(findColor(out, 'string'), '#222222');
  assert.equal(findColor(out, 'keyword'), '#333333');
  assert.equal(findColor(customizationRules({ '[Other]': { keywords: '#333333' } }, 'Dark'), 'keyword'), undefined);
});
