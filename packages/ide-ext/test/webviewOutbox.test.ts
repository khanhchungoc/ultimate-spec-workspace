import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebviewOutbox } from '../src/webviewOutbox.ts';

const setup = (startReady = false) => {
  const sent: unknown[] = [];
  return { sent, box: createWebviewOutbox((m) => void sent.push(m), startReady) };
};

test('messages go straight through while the page is ready', () => {
  const { sent, box } = setup(true);
  box.post({ type: 'reload' });
  box.post({ type: 'switchFile', path: 'a.md' });
  assert.deepEqual(sent, [{ type: 'reload' }, { type: 'switchFile', path: 'a.md' }]);
});

test('state-carrying messages wait until the page is ready, then go out in order', () => {
  const { sent, box } = setup();
  box.post({ type: 'switchFile', path: 'a.md' });
  box.post({ type: 'addFileNote', path: 'a.md' });
  box.post({ type: 'reviewNotice', path: 'b.pdf' });
  box.post({ type: 'searchInFolder', path: 'docs' });
  assert.deepEqual(sent, []);
  box.setReady();
  assert.deepEqual(
    sent.map((m) => (m as { type: string }).type),
    ['switchFile', 'addFileNote', 'reviewNotice', 'searchInFolder']
  );
  assert.equal(box.isReady(), true);
});

test('only the newest switchFile, searchInFolder and syntaxColors are kept', () => {
  const { sent, box } = setup();
  box.post({ type: 'switchFile', path: 'a.md' });
  box.post({ type: 'addFileNote', path: 'a.md' });
  box.post({ type: 'switchFile', path: 'b.md', headingSlug: 'x' });
  box.post({ type: 'syntaxColors', css: '1' });
  box.post({ type: 'syntaxColors', css: '2' });
  box.setReady();
  assert.deepEqual(sent, [
    { type: 'addFileNote', path: 'a.md' },
    { type: 'switchFile', path: 'b.md', headingSlug: 'x' },
    { type: 'syntaxColors', css: '2' },
  ]);
});

test('per-file messages collapse per file, not across files', () => {
  const { sent, box } = setup();
  box.post({ type: 'reviewedCopyChanged', path: 'a.md' });
  box.post({ type: 'reviewedCopyChanged', path: 'b.md' });
  box.post({ type: 'reviewedCopyChanged', path: 'a.md' });
  box.post({ type: 'addFileNote', path: 'a.md' });
  box.post({ type: 'addFileNote', path: 'a.md' });
  box.setReady();
  assert.deepEqual(sent, [
    { type: 'reviewedCopyChanged', path: 'b.md' },
    { type: 'reviewedCopyChanged', path: 'a.md' },
    { type: 'addFileNote', path: 'a.md' },
  ]);
});

test('messages the page re-reads on load are dropped while it is not ready', () => {
  const { sent, box } = setup();
  for (const type of ['reload', 'fileActivity', 'themeChanged', 'settingsChanged', 'expandedDirs', 'externalChange', 'whatever']) {
    box.post({ type, path: 'a.md' });
  }
  box.post(null);
  box.post('text');
  box.setReady();
  assert.deepEqual(sent, []);
});

test('a hidden page holds messages again, and a second ready flushes only the new ones', () => {
  const { sent, box } = setup(true);
  box.setNotReady();
  assert.equal(box.isReady(), false);
  box.post({ type: 'switchFile', path: 'a.md' });
  assert.deepEqual(sent, []);
  box.setReady();
  box.setReady();
  assert.deepEqual(sent, [{ type: 'switchFile', path: 'a.md' }]);
});
