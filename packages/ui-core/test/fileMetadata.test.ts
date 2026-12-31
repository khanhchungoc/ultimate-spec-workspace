import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFileMetadataEntries,
  computeDocumentStats,
  createFileMetadataSection,
  renderFileMetadataRowsHtml,
} from '../src/ui/fileMetadata.ts';

test('computeDocumentStats handles empty, whitespace-only, LF, and CRLF documents', () => {
  assert.deepEqual(computeDocumentStats(''), { lines: 0, words: 0, tokens: 0 });
  assert.deepEqual(computeDocumentStats('   \n\n  \t '), { lines: 3, words: 0, tokens: 3 });
  assert.deepEqual(computeDocumentStats('# Title\n\nHello world from Spec Browser'), {
    lines: 3,
    words: 7,
    tokens: 10,
  });
  assert.deepEqual(computeDocumentStats('Line one\r\nLine two\r\n'), {
    lines: 3,
    words: 4,
    tokens: 5,
  });
});

test('buildFileMetadataEntries formats ready FileMetadata with name, path, size, modified, lines, words, and token estimate', () => {
  const entries = buildFileMetadataEntries({
    relativePath: 'domains/payments/spec.md',
    text: '# Spec\n\nTwo three four',
    fileMeta: {
      name: 'spec.md',
      size: 2048,
      modifiedAt: '2026-12-01T10:30:00.000Z',
    },
    loadState: 'ready',
  });

  const byKey = Object.fromEntries(entries.map((e) => [e.key, e]));
  assert.equal(byKey.name.value, 'spec.md');
  assert.equal(byKey.path.label, 'Path');
  assert.equal(byKey.path.value, 'domains/payments/spec.md');
  assert.equal(byKey.path.title, 'domains/payments/spec.md');
  assert.equal(byKey.size.value, '2.0 KB');
  assert.equal(byKey.size.title, '2,048 bytes');
  assert.equal(byKey.size.muted, false);
  assert.equal(byKey.modified.value, '2026-12-01 10:30:00 UTC');
  assert.equal(byKey.modified.title, '2026-12-01T10:30:00.000Z');
  assert.equal(byKey.modified.muted, false);
  assert.equal(byKey.lines.value, '3');
  assert.equal(byKey.words.value, '5');
  assert.equal(byKey.tokens.label, 'Token size (est.)');
  assert.equal(byKey.tokens.value, '~6');
  assert.match(byKey.tokens.title ?? '', /~6 tokens/);
});

test('buildFileMetadataEntries handles loading and error/fallback states gracefully', () => {
  const loadingEntries = buildFileMetadataEntries({
    relativePath: 'notes/draft.md',
    text: 'Draft text',
    fileMeta: null,
    loadState: 'loading',
  });
  const loadingByKey = Object.fromEntries(loadingEntries.map((e) => [e.key, e]));
  assert.equal(loadingByKey.name.value, 'draft.md');
  assert.equal(loadingByKey.size.value, 'Loading…');
  assert.equal(loadingByKey.size.muted, true);
  assert.equal(loadingByKey.modified.value, 'Loading…');
  assert.equal(loadingByKey.modified.muted, true);

  const utf8Text = 'Xin chào'; // 9 UTF-8 bytes
  const fallbackEntries = buildFileMetadataEntries({
    relativePath: 'notes/draft.md',
    text: utf8Text,
    fileMeta: null,
    loadState: 'error',
  });
  const fallbackByKey = Object.fromEntries(fallbackEntries.map((e) => [e.key, e]));
  assert.equal(fallbackByKey.size.value, '9 B');
  assert.equal(fallbackByKey.size.title, '9 bytes');
  assert.equal(fallbackByKey.modified.value, '—');
  assert.equal(fallbackByKey.modified.muted, true);
});

test('renderFileMetadataRowsHtml escapes XSS payloads in metadata values and titles', () => {
  const html = renderFileMetadataRowsHtml([
    {
      key: 'name',
      label: 'Name',
      value: '<script>alert(1)</script>.md',
      title: '"<img src=x onerror=alert(1)>"',
    },
    {
      key: 'modified',
      label: 'Modified',
      value: '—',
      muted: true,
    },
  ]);

  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;.md'));
  assert.ok(html.includes('&quot;&lt;img src=x onerror=alert(1)&gt;&quot;'));
  assert.ok(html.includes('sb-file-meta-val sb-file-meta-val-muted'));
  assert.ok(html.includes('sb-file-meta-copy-btn'));
  assert.ok(html.includes('data-copy-value="&lt;script&gt;alert(1)&lt;/script&gt;.md"'));
});

test('renderFileMetadataRowsHtml adds copy button only for name row', () => {
  const html = renderFileMetadataRowsHtml([
    { key: 'name', label: 'Name', value: 'spec.md' },
    { key: 'size', label: 'Size', value: '1.2 KB' },
    { key: 'words', label: 'Words', value: '120' },
    { key: 'tokens', label: 'Token size (est.)', value: '~30' },
  ]);

  const copyMatches = html.match(/sb-file-meta-copy-btn/g) ?? [];
  assert.equal(copyMatches.length, 1);
  assert.ok(html.includes('data-copy-value="spec.md"'));
});

test('createFileMetadataSection builds semantic <details>/<summary> and emits onToggle on state change', () => {
  const makeMockEl = (tag: string): any => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<() => void>>();
    const children: any[] = [];
    let openVal = false;
    let html = '';
    let text = '';
    const el: any = {
      tagName: tag.toUpperCase(),
      className: '',
      children,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      appendChild: (c: any) => {
        children.push(c);
        return c;
      },
      append: (...nodes: any[]) => {
        children.push(...nodes);
      },
      addEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      set innerHTML(v: string) {
        html = v;
      },
      get innerHTML() {
        return html;
      },
      set textContent(v: string) {
        text = v;
      },
      get textContent() {
        return text;
      },
      set open(v: boolean) {
        openVal = Boolean(v);
      },
      get open() {
        return openVal;
      },
      dispatchToggle: (nextOpen: boolean) => {
        openVal = nextOpen;
        for (const fn of listeners.get('toggle') ?? []) fn();
      },
    };
    return el;
  };

  const docMock: any = {
    createElement: (tag: string) => makeMockEl(tag),
  };

  const toggleEvents: boolean[] = [];
  const details = createFileMetadataSection(docMock as Document, {
    entries: [
      { key: 'name', label: 'Name', value: 'spec.md' },
      { key: 'lines', label: 'Lines', value: '12' },
    ],
    open: true,
    onToggle: (isOpen) => toggleEvents.push(isOpen),
  }) as any;

  assert.equal(details.tagName, 'DETAILS');
  assert.equal(details.className, 'sb-file-meta-panel');
  assert.equal(details.open, true);
  assert.equal(details.getAttribute('aria-label'), 'File metadata');
  assert.equal(details.children[0].tagName, 'SUMMARY');
  assert.equal(details.children[0].children[0].tagName, 'SPAN');
  assert.equal(details.children[0].children[0].textContent, 'File metadata');

  const dl = details.children[1].children[0];
  assert.equal(dl.tagName, 'DL');
  assert.ok(dl.innerHTML.includes('spec.md'));
  assert.ok(dl.innerHTML.includes('12'));

  // Spurious toggle with unchanged state should not trigger callback
  details.dispatchToggle(true);
  assert.deepEqual(toggleEvents, []);

  // User collapse and re-expand
  details.dispatchToggle(false);
  details.dispatchToggle(true);
  assert.deepEqual(toggleEvents, [false, true]);
});

test('the Remote row follows Path: a link with a copy button, "Not pushed yet", or no row', () => {
  const base = { relativePath: 'a.md', text: '', fileMeta: null, loadState: 'ready' as const };
  const url = 'https://github.com/o/r/blob/main/a.md';
  const linked = buildFileMetadataEntries({ ...base, remoteLink: { service: 'GitHub', url } });
  assert.deepEqual(linked.map((e) => e.key).slice(1, 4), ['path', 'remote', 'size']);
  const html = renderFileMetadataRowsHtml(linked);
  assert.match(html, /data-open-url="https:\/\/github\.com\/o\/r\/blob\/main\/a\.md">Open on GitHub</);
  assert.match(html, /data-copy-value="https:[^"]*" aria-label="Copy Remote link"/);

  const unpushed = buildFileMetadataEntries({ ...base, remoteLink: { service: 'GitHub' } });
  assert.equal(unpushed[2].value, 'Not pushed yet');
  assert.doesNotMatch(renderFileMetadataRowsHtml(unpushed), /data-open-url/);

  const unsafe = buildFileMetadataEntries({ ...base, remoteLink: { service: 'GitHub', url: 'javascript:alert(1)' } });
  assert.equal(unsafe[2].href, undefined);
  assert.ok(buildFileMetadataEntries(base).every((e) => e.key !== 'remote'));
});
