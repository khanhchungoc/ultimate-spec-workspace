import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HtmlReviewPick } from '../src/diagrams/htmlPreview.ts';
import type { ReviewNote } from '../src/markdown/reviewNotes.ts';
import { collectReviewFilePaths, htmlPickDraft, snipSlug } from '../src/ui/reviewMode.ts';

const rect = { top: 0, left: 0, bottom: 0, right: 0 };

test('a pick in an HTML page becomes a draft with the lines of the page when they are known', () => {
  const page = '<h1>Title</h1>\n<p>Pay in 30 days</p>\n';
  const text = { kind: 'text', text: 'Pay in 30 days', rect } as HtmlReviewPick;
  assert.deepEqual(htmlPickDraft(text, 'page.html', page), {
    path: 'page.html',
    kind: 'text',
    startLine: 2,
    endLine: 2,
    snippet: 'Pay in 30 days',
  });
  assert.deepEqual(htmlPickDraft({ ...text, text: 'made by a script' }, 'page.html', page), {
    path: 'page.html',
    kind: 'text',
    snippet: 'made by a script',
  });
  assert.deepEqual(htmlPickDraft({ ...text, kind: 'block', startLine: 7 } as HtmlReviewPick, 'page.html', page), {
    path: 'page.html',
    kind: 'block',
    startLine: 7,
    endLine: 7,
    snippet: 'Pay in 30 days',
  });
});

test('a table row in an HTML page is quoted as Markdown, with the header if there is one', () => {
  const pick = { kind: 'table', text: 'a b', rect, startLine: 3, endLine: 4, tableRow: ['a', 'b'] } as HtmlReviewPick;
  const plain = { path: 'p.html', kind: 'table', startLine: 3, endLine: 4, snippet: '| a | b |' };
  assert.deepEqual(htmlPickDraft(pick, 'p.html', ''), plain);
  assert.deepEqual(htmlPickDraft({ ...pick, tableHeader: ['X', 'Y'] }, 'p.html', ''), {
    ...plain,
    tableHeaderMd: '| X | Y |\n| :--- | :--- |',
  });
});

test('the chat gets the saved snips and the files with a whole-file note, each once', () => {
  const note = (over: Partial<ReviewNote>) => ({ id: 'n', path: 'a.md', kind: 'block', snippet: '', comment: '', ...over }) as ReviewNote;
  assert.deepEqual(
    collectReviewFilePaths([
      note({}),
      note({ kind: 'file' }),
      note({ kind: 'snip', snipPath: '.spec-review/snips/01-login.png' }),
      note({ kind: 'snip' }),
      note({ kind: 'file' }),
    ]),
    ['a.md', '.spec-review/snips/01-login.png']
  );
});

test('the file name of a snip is short and safe', () => {
  assert.equal(snipSlug('Login Screen (v2).png'), 'login-screen-v2');
  assert.equal(snipSlug('***'), 'snip');
  assert.equal(snipSlug('a'.repeat(80)).length, 40);
});
