import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocLoadingIndicator, fetchDocOpenBatch } from '../src/ui/docLoading.ts';
import { createFakeDocument } from './fakeDom.ts';

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
  mock.timers.reset();
});

test('createDocLoadingIndicator shows immediately when #sb-doc is empty and clears on completion', () => {
  const doc = createFakeDocument();
  const docEl = doc.createElement('div');
  const loading = createDocLoadingIndicator(docEl as unknown as HTMLElement, 120);

  loading.start(1);
  assert.equal(docEl.childNodes.length, 1);
  assert.equal(docEl.childNodes[0].classList.contains('sb-spec-doc-loading'), true);
  assert.equal(docEl.childNodes[0].classList.contains('is-switching'), false);
  assert.equal(docEl.childNodes[0].getAttribute('role'), 'status');
  assert.match(docEl.childNodes[0].innerHTML, /sb-search-spinner/);

  loading.clear();
  assert.equal(docEl.childNodes.length, 0);
});

test('createDocLoadingIndicator debounces by 120ms when switching from an existing document', () => {
  const doc = createFakeDocument();
  const docEl = doc.createElement('div');
  const existingBlock = doc.createElement('div');
  existingBlock.className = 'sb-block';
  docEl.appendChild(existingBlock);

  const loading = createDocLoadingIndicator(docEl as unknown as HTMLElement, 120);

  // Fast open (<120ms): must not flicker loading indicator.
  loading.start(1);
  mock.timers.tick(100);
  assert.equal(docEl.querySelectorAll('.sb-spec-doc-loading').length, 0);
  loading.clear(1);
  mock.timers.tick(50);
  assert.equal(docEl.querySelectorAll('.sb-spec-doc-loading').length, 0);

  // Slow open (>=120ms): prepends switching indicator.
  loading.start(2);
  mock.timers.tick(119);
  assert.equal(docEl.querySelectorAll('.sb-spec-doc-loading').length, 0);
  mock.timers.tick(1);
  const indicators = docEl.querySelectorAll('.sb-spec-doc-loading');
  assert.equal(indicators.length, 1);
  assert.equal(indicators[0].classList.contains('is-switching'), true);
  assert.equal(docEl.childNodes[0], indicators[0], 'prepended at top of document');

  // Superseded seq 1 must not clear seq 2 indicator.
  loading.clear(1);
  assert.equal(docEl.querySelectorAll('.sb-spec-doc-loading').length, 1);

  loading.clear(2);
  assert.equal(docEl.querySelectorAll('.sb-spec-doc-loading').length, 0);
});

test('fetchDocOpenBatch starts openFile, readFile, and loadReviewedCopy concurrently', async () => {
  const started: string[] = [];
  let resolveOpen!: () => void;
  let resolveRead!: (v: string) => void;
  let resolveReviewed!: (v: string | null) => void;

  const p = fetchDocOpenBatch({
    openFile: () =>
      new Promise<void>((r) => {
        started.push('openFile');
        resolveOpen = r;
      }),
    readFile: () =>
      new Promise<string>((r) => {
        started.push('readFile');
        resolveRead = r;
      }),
    loadReviewedCopy: () =>
      new Promise<string | null>((r) => {
        started.push('loadReviewedCopy');
        resolveReviewed = r;
      }),
  });

  // All three must start before any resolves.
  assert.deepEqual(started, ['openFile', 'readFile', 'loadReviewedCopy']);
  resolveRead('# Hello');
  resolveReviewed('# Prev');
  resolveOpen();

  const res = await p;
  assert.equal(res.openError, null);
  assert.equal(res.readFailed, false);
  assert.equal(res.text, '# Hello');
  assert.equal(res.reviewedCopy, '# Prev');
});

test('fetchDocOpenBatch reports missing file when readFile fails and openFile succeeds', async () => {
  const res = await fetchDocOpenBatch({
    openFile: async () => {},
    readFile: async () => {
      throw new Error('ENOENT');
    },
    loadReviewedCopy: async () => null,
  });
  assert.equal(res.openError, null);
  assert.equal(res.readFailed, true);
});
