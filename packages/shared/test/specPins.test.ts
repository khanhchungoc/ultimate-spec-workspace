import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecConfigYaml } from '../src/specConfigYaml.ts';
import { parsePinnedSpecs, setPinnedSpecs } from '../src/specPins.ts';

const ODD_KEYS = ['docs/a.md#heading', 'epics/room booking/a.md', 'say "hi".md', "it's.md", 'plain/a.md', 'null'];

test('keys with #, spaces and quotes come back as they were written', () => {
  const text = setPinnedSpecs('autoDetect: true\n', ODD_KEYS);
  assert.deepEqual(parsePinnedSpecs(text), ODD_KEYS);
});

test('reads block, inline and unindented lists, with comments', () => {
  assert.deepEqual(parsePinnedSpecs('pinned:\n  - a.md # first\n  # between\n  - "b # c.md" # second\nroots:\n  - docs\n'), ['a.md', 'b # c.md']);
  assert.deepEqual(parsePinnedSpecs('pinned: [a.md, "b, c.md", \'d.md#x\'] # team\n'), ['a.md', 'b, c.md', 'd.md#x']);
  assert.deepEqual(parsePinnedSpecs('pinned:\n- a.md\n- docs/b.md#part\nautoDetect: true\n'), ['a.md', 'docs/b.md#part']);
  assert.deepEqual(parsePinnedSpecs('\uFEFFpinned:\r\n  - a.md\r\n'), ['a.md']);
  assert.deepEqual(parsePinnedSpecs('autoDetect: true\n# pinned: [x.md]\n'), []);
});

test('a change keeps every other line byte for byte, with CRLF, comments and unknown keys', () => {
  const before = '# Team\r\nautoDetect: true\r\n\r\npinned:\r\n  - a.md # keep me\r\n  # and me\r\n  - b.md\r\n\r\nmyOwnKey: {x: 1}  # odd\r\nlevels:\r\n  drafts: ignore\r\n';
  const after = setPinnedSpecs(before, ['a.md', 'c.md']);
  assert.equal(after, before.replace('  - b.md\r\n', '  - c.md\r\n'));
  assert.equal(setPinnedSpecs(before, ['b.md', 'a.md']), before, 'the same pins change nothing');
});

test('an inline or unindented list keeps its form of indent and its comment', () => {
  assert.equal(setPinnedSpecs('pinned: [a.md] # team\n', ['a.md', 'b.md']), 'pinned: # team\n  - a.md\n  - b.md\n');
  assert.equal(setPinnedSpecs('pinned:\n- a.md\nroots:\n  - docs\n', ['a.md', 'b.md']), 'pinned:\n- a.md\n- b.md\nroots:\n  - docs\n');
});

test('pin then unpin restores the original text', () => {
  for (const original of ['autoDetect: true\nmine: 1 # x\n', '# only a comment\n\n', 'autoDetect: false\r\nroots:\r\n  - docs\r\n']) {
    const pinned = setPinnedSpecs(original, ['a.md']);
    assert.deepEqual(parsePinnedSpecs(pinned), ['a.md']);
    assert.equal(setPinnedSpecs(pinned, []), original);
  }
});

test('an empty file gets a header, and no section without pins', () => {
  assert.equal(setPinnedSpecs('', []), '');
  const text = setPinnedSpecs('', ['a.md']);
  assert.match(text, /^# Ultimate Spec Explorer[^]*\npinned:\n  - a\.md\n$/);
  assert.doesNotMatch(setPinnedSpecs(text, []), /pinned:/);
});

test('the folder setup does not see the pins', () => {
  assert.equal(parseSpecConfigYaml(setPinnedSpecs('', ['a.md', 'b: c.md'])), null);
  assert.equal(parseSpecConfigYaml('pinned:\n- a.md\n- docs/b.md\n'), null);
  const setup = 'autoDetect: false\nroots:\n  - docs\nlevels:\n  drafts: ignore\n';
  assert.deepEqual(parseSpecConfigYaml(setPinnedSpecs(setup, ['a.md'])), parseSpecConfigYaml(setup));
  assert.deepEqual(parseSpecConfigYaml(`pinned:\n- a.md\n${setup}`), parseSpecConfigYaml(setup));
});
