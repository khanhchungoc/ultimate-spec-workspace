import test from 'node:test';
import assert from 'node:assert/strict';
import type { Language } from '@codemirror/language';
import { classHighlighter, highlightTree } from '@lezer/highlight';
import { languageFor } from '../src/ui/codeFileView.ts';

/** Classes of the coloured pieces, keyed by their text. */
function colours(ext: string, text: string): Map<string, string> {
  const out = new Map<string, string>();
  const tree = (languageFor(ext) as Language).parser.parse(text);
  highlightTree(tree, classHighlighter, (from, to, cls) => out.set(text.slice(from, to), cls));
  return out;
}

test('JSON Lines colours every record, and JSON with comments colours the comment', () => {
  for (const ext of ['.jsonl', '.ndjson']) {
    const c = colours(ext, '{"a": 1}\n{"b": 22}\n');
    assert.match(c.get('1') ?? '', /tok-number/, ext);
    assert.match(c.get('22') ?? '', /tok-number/, ext);
  }
  assert.match(colours('.jsonc', '// note\n{"a": 1}\n').get('// note') ?? '', /tok-comment/);
});

test('feature, sql, toml and ini files are colour-coded', () => {
  assert.match(colours('.sql', 'SELECT id FROM users').get('SELECT') ?? '', /tok-keyword/);
  assert.ok(colours('.feature', 'Feature: Login\n  Scenario: Ok\n    Given a user\n').size > 0);
  assert.ok(colours('.toml', '[app]\nport = 80\n').size > 0);
  assert.ok(colours('.ini', '[app]\nport=80\n').size > 0);
});
