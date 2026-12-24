import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StorageAdapter } from '../src/adapter.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createHtmlExchange, describeImport } from '../src/ui/htmlExchange.ts';

type Plan = Parameters<typeof describeImport>[0];

const newComment = (line: number, text: string) => ({ targetBlockStartLine: line, authoredText: text }) as Plan['newComments'][number];
const update = (addedReplies: string[], nextStatus?: 'open' | 'resolved') =>
  ({ addedReplies, nextStatus, existing: { text: 'Is 30s right?' } }) as Plan['updates'][number];

test('the import dialog says what comes in', () => {
  const words = describeImport({
    newComments: [newComment(4, '[Alex] Add a limit')],
    updates: [update(['[Alex] Yes'], 'resolved'), update(['a', 'b'])],
    unanchoredCount: 0,
  });
  assert.equal(words.summary, '1 new comment, 3 new replies, 1 status update');
  assert.deepEqual(words.previewItems, [
    'New (L4): [Alex] Add a limit',
    'Reply: [Alex] Yes',
    'Status -> resolved: Is 30s right?',
    'Reply: a',
    'Reply: b',
  ]);
  assert.equal(words.fallbackNote, '');
});

test('the import dialog leaves out what is not there, and cuts a long list and long texts', () => {
  const words = describeImport({
    newComments: Array.from({ length: 9 }, (_, i) => newComment(i + 1, 'x'.repeat(200))),
    updates: [],
    unanchoredCount: 2,
  });
  assert.equal(words.summary, '9 new comments');
  assert.equal(words.previewItems.length, 6);
  assert.equal(words.previewItems[0], `New (L1): ${'x'.repeat(100)}`);
  assert.match(words.fallbackNote, /^ 2 comments could not match an exact line/);
});

test('export and import need an open Markdown file', async () => {
  const session = createAppSession();
  const said: string[] = [];
  const exchange = createHtmlExchange(session, {
    adapter: {} as StorageAdapter,
    container: {} as HTMLElement,
    docEl: {} as HTMLElement,
    loadedDiagramHtml: () => undefined,
    loadFile: async () => undefined,
    mutateCommentsMarkdown: () => assert.fail('nothing to change'),
    flashStatus: (text) => said.push(text),
  });
  await exchange.exportHtml();
  session.activePath = 'src/main.py';
  await exchange.importHtml('<html></html>');
  await exchange.pickAndImportHtml();
  assert.deepEqual(said, [
    'Open a Markdown file to export HTML.',
    'Open a Markdown file before importing HTML comments.',
    'Open a Markdown file before importing HTML comments.',
  ]);
});
