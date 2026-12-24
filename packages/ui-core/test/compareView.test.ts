import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GitCommitInfo, StorageAdapter } from '../src/adapter.ts';
import type { JumpPillController } from '../src/diff/diffUi.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createCompareView, replaceLines } from '../src/ui/compareView.ts';

const commit = (hash: string): GitCommitInfo => ({
  hash,
  shortHash: hash,
  authorName: 'Ana',
  authorDate: '2026-01-01T00:00:00Z',
  subject: `Commit ${hash}`,
});

/** The compare view of an open file, and a list of what it did to the page. */
function openFile(getFileAtCommit: (path: string, hash: string) => Promise<string>) {
  const session = createAppSession();
  session.activePath = 'specs/a.md';
  session.currentText = 'now';
  const did: string[] = [];
  const log = (name: string) => () => void did.push(name);
  const compare = createCompareView(session, {
    adapter: { capabilities: { gitHistory: true }, git: { getFileAtCommit } } as unknown as StorageAdapter,
    rootEl: {} as HTMLElement,
    jumpPill: {
      setMode: (mode: string) => did.push(`pill ${mode}`),
      setCompareInfo: () => undefined,
      setLeftOffset: () => undefined,
    } as unknown as JumpPillController,
    setEditingToolbar: log('toolbar'),
    clearFlashTimer: () => undefined,
    flashStatus: (text) => did.push(text),
    bottomLeftOffset: () => 0,
    setChangesSuspended: (on) => did.push(on ? 'changes off' : 'changes on'),
    recomputeDiffs: log('diff'),
    renderDocument: log('render'),
    renderNotices: log('notices'),
    applyDocumentMutation: (next) => {
      session.currentText = next;
    },
    updateSaveUi: log('save ui'),
  });
  return { session, did, compare };
}

test('replaceLines puts an old slice in the place of the lines, with the line ends of the text', () => {
  assert.equal(replaceLines('a\nb\nc\nd', { startLine: 2, endLine: 3 }, 'x'), 'a\nx\nd');
  assert.equal(replaceLines('a\r\nb\r\nc', { startLine: 3, endLine: 3 }, 'x\ny'), 'a\r\nb\r\nx\r\ny');
  assert.equal(replaceLines('a\nb', { startLine: 1, endLine: 1 }, ''), 'b');
});

test('a commit is compared with the one before it, and exit goes back to the document', async () => {
  const { session, did, compare } = openFile(async (_path, hash) => `text of ${hash}`);
  await compare.enter(commit('c2'), { prevCommit: commit('c1'), isSinceHead: false });
  assert.equal(session.compareSession?.baseText, 'text of c1');
  assert.equal(session.compareSession?.targetText, 'text of c2');
  assert.deepEqual(did, ['pill history', 'changes off', 'diff', 'render', 'notices']);

  did.length = 0;
  compare.exit();
  assert.equal(session.compareSession, null);
  assert.deepEqual(did, ['pill review', 'changes on', 'diff', 'render', 'notices']);
  did.length = 0;
  compare.exit();
  assert.deepEqual(did, [], 'nothing to leave');
});

test('changes since the last commit show a new file as added', async () => {
  const { session, compare } = openFile(async () => {
    throw new Error('not in HEAD');
  });
  await compare.enter(commit('HEAD'), { prevCommit: null, isSinceHead: true });
  assert.equal(session.compareSession?.baseText, '');
  assert.equal(session.compareSession?.targetText, undefined);
  assert.equal(session.compareSession?.isCommitCompare, false);
});

test('an old version that arrives too late is not shown', async () => {
  let arrive = (_text: string) => {};
  const { session, did, compare } = openFile(() => new Promise((resolve) => (arrive = resolve)));
  const opening = compare.enter(commit('HEAD'), { prevCommit: null, isSinceHead: true });
  session.activePath = 'specs/b.md';
  arrive('old text');
  await opening;
  assert.equal(session.compareSession, null);
  assert.deepEqual(did, []);
});

test('hiding a change moves the old version when comparing, else the reviewed text', () => {
  const { session, compare } = openFile(async () => '');
  session.currentText = '# A\n\nnew\n';
  session.lastReviewedText = '# A\n\nold\n';
  compare.enterSnapshot('# A\n\nolder\n', 'Before AI edit');
  assert.equal(session.compareSession?.label, 'Before AI edit');
  compare.acceptEntry('no-such-change');
  assert.equal(session.lastReviewedText, '# A\n\nold\n');
  compare.end();
  assert.equal(session.compareSession, null);
});
