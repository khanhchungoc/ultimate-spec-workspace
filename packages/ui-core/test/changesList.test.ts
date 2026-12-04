import test from 'node:test';
import assert from 'node:assert/strict';
import { changesLabelText, fileCountsText, renderChangesPanelHtml } from '../src/ui/changesList.ts';

type Item = Parameters<typeof renderChangesPanelHtml>[0]['items'][number];

function item(path: string, over: Record<string, unknown> = {}, flags: { changing?: boolean; open?: boolean } = {}): Item {
  return {
    summary: {
      path,
      status: 'changed',
      changeCount: 2,
      linesAdded: 3,
      linesRemoved: 1,
      lines: [
        { entryId: 'e1', kind: 'modified', text: 'Paragraph under “Scope” edited' },
        { entryId: 'e2', kind: 'added', text: 'Heading “New” added' },
      ],
      ...over,
    },
    changing: flags.changing ?? false,
    open: flags.open ?? false,
  } as Item;
}

test('changesLabelText', () => {
  assert.equal(changesLabelText([]), '');
  assert.equal(changesLabelText([item('a.md')]), '1 file changed');
  assert.equal(changesLabelText([item('a.md'), item('b.md'), item('c.md')]), '3 files changed');
  assert.equal(changesLabelText([item('a.md'), item('b.md', {}, { changing: true })]), '2 files changing');
});

test('fileCountsText', () => {
  assert.equal(fileCountsText(item('a.md').summary), '2 changes · +3 −1');
  assert.equal(fileCountsText(item('a.md', { changeCount: 1 }).summary), '1 change · +3 −1');
  assert.equal(fileCountsText(item('a.md', { status: 'added', linesAdded: 40 }).summary), 'New file · 40 lines');
  assert.equal(fileCountsText(item('a.md', { status: 'added', linesAdded: 1 }).summary), 'New file · 1 line');
  assert.equal(fileCountsText(item('a.md', { status: 'deleted' }).summary), 'Deleted');
});

test('panel escapes paths and line text', () => {
  const html = renderChangesPanelHtml(
    { items: [item('<img src=x onerror=1>.md', { lines: [{ entryId: 'a"b', kind: 'added', text: '<b>x</b>' }] })], activePath: '<img src=x onerror=1>.md' },
    new Set(['<img src=x onerror=1>.md'])
  );
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>x'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(html.includes('data-id="a&quot;b"'));
});

test('reject disabled while changing, enabled otherwise', () => {
  const state = { items: [item('a.md', {}, { changing: true }), item('b.md')], activePath: 'a.md' };
  const html = renderChangesPanelHtml(state, new Set(['a.md']));
  const rejects = html.match(/<button[^>]*sb-changes-reject-(?:file|line)[^>]*>/g) ?? [];
  const disabled = rejects.filter((b) => b.includes(' disabled'));
  // a.md: file + 2 lines disabled; b.md file reject enabled
  assert.equal(disabled.length, 3);
  assert.equal(rejects.length, 4);
  assert.ok(disabled.every((b) => b.includes('title="Still being changed"')));
  assert.ok(html.includes('Updating…'));
});

test('prev/next index and counts header', () => {
  const items = [item('a.md'), item('b.md'), item('c.md')];
  assert.ok(renderChangesPanelHtml({ items, activePath: 'b.md' }, new Set()).includes('2 / 3'));
  assert.ok(renderChangesPanelHtml({ items, activePath: '' }, new Set()).includes('– / 3'));
  assert.ok(renderChangesPanelHtml({ items, activePath: 'a.md' }, new Set()).includes('sb-changes-count">3 files<'));
  assert.ok(renderChangesPanelHtml({ items: [items[0]], activePath: '' }, new Set()).includes('sb-changes-count">1 file<'));
});

test('lines only for expanded paths; expand toggle label', () => {
  const items = [item('a.md'), item('b.md')];
  const html = renderChangesPanelHtml({ items, activePath: 'a.md' }, new Set(['a.md']));
  assert.equal((html.match(/data-act="jump"/g) ?? []).length, 2);
  assert.ok(html.includes('aria-expanded="true"'));
  assert.ok(html.includes('aria-expanded="false"'));
  assert.ok(!renderChangesPanelHtml({ items, activePath: 'a.md' }, new Set()).includes('data-act="jump"'));
});

test('added and deleted files: titles and no chevron', () => {
  const items = [
    item('new.md', { status: 'added', lines: [], linesAdded: 5 }),
    item('gone.md', { status: 'deleted', lines: [] }),
  ];
  const html = renderChangesPanelHtml({ items, activePath: '' }, new Set(['new.md', 'gone.md']));
  assert.ok(html.includes('title="Delete file"'));
  assert.ok(html.includes('title="Forget deleted file"'));
  assert.ok(html.includes('title="Restore file"'));
  assert.ok(!html.includes('data-act="toggle-file"'));
  assert.ok(!html.includes('data-act="jump"'));
});

test('only file name, counts and the toolbar are always shown; Accept / Reject sit in a hover group', () => {
  const html = renderChangesPanelHtml({ items: [item('a.md', {}, { open: true }), item('b.md')], activePath: 'a.md' }, new Set());
  assert.ok(!html.includes('sb-changes-open"'));
  assert.ok(!html.includes('Expand all') && !html.includes('Prev file'));
  assert.equal((html.match(/class="sb-changes-actions"/g) ?? []).length, 2);
  assert.ok(html.indexOf('data-act="accept-all"') > html.indexOf('sb-changes-body'), 'Accept all is in the footer');
});
