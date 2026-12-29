import test from 'node:test';
import assert from 'node:assert/strict';
import type { RemoteCliStatus, RemoteCommentsConfig, RemoteCommentsFetchResult, RemoteTicketRef } from '../../shared/src/remoteComments.ts';
import type { StorageAdapter } from '../src/adapter.ts';
import type { SpecCommentItem } from '../src/markdown/comments.ts';
import type { SpecModel } from '../src/specView.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createRemoteCommentsFeature } from '../src/ui/remoteCommentsFeature.ts';
import { createRemoteCommentsComposer } from '../src/ui/remoteCommentsComposer.ts';
import { createFakeDocument, FakeEl } from './fakeDom.ts';

const SPEC = 'specs/a.md';
const OTHER = 'specs/b.md';
const WITH_TICKET = '---\nado: https://dev.azure.com/acme/Rooms/_workitems/edit/7\n---\n# A\n';

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const fileComment = (status: 'open' | 'resolved' = 'open') => ({ status }) as SpecCommentItem;

interface Options {
  status?: Partial<RemoteCliStatus>;
  fetch?: (ticket: RemoteTicketRef) => Promise<RemoteCommentsFetchResult>;
  platform?: 'ado';
}

function harness(options: Options = {}) {
  const doc = createFakeDocument();
  const globals = globalThis as unknown as { document: unknown; window: unknown };
  globals.document = doc;
  let onFocus = () => {};
  globals.window = {
    addEventListener: (_type: string, fn: () => void) => { onFocus = fn; },
    removeEventListener() {},
    innerWidth: 1280,
    innerHeight: 800,
  };
  const session = createAppSession();
  session.activePath = SPEC;
  session.currentText = WITH_TICKET;
  session.settings = { ...session.settings, remoteComments: options.platform ? { platform: options.platform } : {} };
  const fetches: Array<{ forceRefresh?: boolean } | undefined> = [];
  const saved: RemoteCommentsConfig[] = [];
  const adapter = {
    capabilities: { remoteComments: true },
    remoteComments: {
      checkStatus: async () => ({ platform: 'ado', installed: true, extensionInstalled: true, authenticated: true, ...options.status }),
      fetchComments: (ticket: RemoteTicketRef, opts?: { forceRefresh?: boolean }) => {
        fetches.push(opts);
        return options.fetch?.(ticket) ?? Promise.resolve({ ok: true, ticket, fetchedAt: '', comments: [] });
      },
      runAction: async () => ({ ok: true, openedTerminal: true }),
      postComment: async () => ({ ok: true }),
    },
  } as unknown as StorageAdapter;
  const model = {
    items: new Map([SPEC, OTHER].map((path) => [path, { key: path, id: '', path, heading: null }])),
    nodes: new Map(),
    all: { title: 'All specs' },
  } as unknown as SpecModel;
  const pane = doc.createElement('div');
  const feature = createRemoteCommentsFeature(session, {
    adapter,
    rightPanelBtnEl: doc.createElement('button') as unknown as HTMLButtonElement,
    rightPanelEl: doc.createElement('div') as unknown as HTMLElement,
    getSpecModel: () => model,
    readSiblingText: () => null,
    saveSettings: () => saved.push(session.settings.remoteComments!),
    showStatus: () => {},
  });
  feature.mountHosts(pane as unknown as HTMLElement);
  const sync = (comments: SpecCommentItem[] = []) => feature.syncWithLocal(() => {}, null, comments);
  const header = (label: string) =>
    pane.querySelectorAll('.sb-cs-header').find((h) => h.querySelector('.sb-cs-label')!.textContent === label)!;
  const expanded = (label: string) => header(label).querySelector('.sb-cs-toggle')!.getAttribute('aria-expanded') === 'true';
  const toggle = (label: string) => header(label).querySelector('.sb-cs-toggle')!.click();
  const button = (name: string) =>
    pane.querySelectorAll('button').concat(doc.body.querySelectorAll('button'))
      .find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  return { session, feature, pane, doc, sync, header, expanded, toggle, button, fetches, saved, focus: () => onFocus() };
}

test('file comments start closed when there are none and open when there are some', () => {
  const empty = harness();
  empty.sync([]);
  assert.equal(empty.expanded('File comments'), false);
  const some = harness();
  some.sync([fileComment()]);
  assert.equal(some.expanded('File comments'), true);
});

test("the user's open or closed choice wins for that file and resets for another", () => {
  const h = harness();
  h.sync([]);
  h.toggle('File comments');
  h.sync([]);
  assert.equal(h.expanded('File comments'), true);
  h.session.activePath = OTHER;
  h.sync([]);
  assert.equal(h.expanded('File comments'), false);
});

test('revealLocal opens the closed file comments', () => {
  const h = harness();
  h.sync([fileComment()]);
  h.toggle('File comments');
  assert.equal(h.expanded('File comments'), false);
  h.feature.revealLocal();
  assert.equal(h.expanded('File comments'), true);
});

test('an empty ticket starts closed without saving that to the workspace settings', async () => {
  const h = harness({ platform: 'ado' });
  h.sync();
  await flush();
  assert.equal(h.expanded('Azure DevOps'), false);
  assert.deepEqual(h.saved, []);
});

test('setup, loading and error states of the ticket section stay open', async () => {
  const setup = harness();
  setup.sync();
  await flush();
  assert.equal(setup.expanded('Remote Backlog'), true);

  const loading = harness({ platform: 'ado', fetch: () => new Promise(() => {}) });
  loading.sync();
  await flush();
  assert.equal(loading.expanded('Azure DevOps'), true);

  const failed = harness({ platform: 'ado', fetch: async () => ({ ok: false, errorCode: 'timeout' }) as RemoteCommentsFetchResult });
  failed.sync();
  await flush();
  assert.equal(failed.expanded('Azure DevOps'), true);
  assert.ok(failed.button('Retry'));
});

test('ticket comments and replies offer Reply and Cite only, no Resolve', async () => {
  const comment = (id: string, parentId?: string) => ({ id, parentId, author: 'Sam', createdAt: '2026-01-01T00:00:00Z', bodyHtml: '', bodyText: 'x', images: [] });
  const h = harness({
    platform: 'ado',
    fetch: async (ticket) => ({ ok: true, ticket, fetchedAt: '', comments: [comment('1'), comment('2', '1')] }) as unknown as RemoteCommentsFetchResult,
  });
  h.sync();
  await flush();
  const rows = h.pane.querySelectorAll('.sb-comment-tools').map((tools) => tools.querySelectorAll('button').map((b) => b.getAttribute('aria-label')));
  assert.deepEqual(rows, [['Reply to Sam', 'Copy for AI'], ['Reply to Sam', 'Copy for AI']]);
});

test('a running load is not started a second time when the panel is drawn again', async () => {
  const h = harness({ platform: 'ado', fetch: () => new Promise(() => {}) });
  h.sync();
  await flush();
  h.session.currentText = `${WITH_TICKET}\nmore text\n`;
  h.sync();
  await flush();
  assert.equal(h.fetches.length, 1);
});

test('a forced refresh loads again, even with comments already shown', async () => {
  const h = harness({ platform: 'ado' });
  h.sync();
  await flush();
  assert.equal(h.fetches.length, 1);
  h.button('More actions').click();
  h.doc.body.querySelectorAll('.sb-menu-item').find((item) => item.innerHTML.includes('>Refresh<'))!.click();
  await flush();
  assert.deepEqual(h.fetches, [undefined, { forceRefresh: true }]);
});

function composer(replyTo?: { name: string }) {
  const doc = createFakeDocument();
  const drafts: number[] = [];
  const root = createRemoteCommentsComposer(doc as unknown as Document, {
    target: { platform: 'ado', ...(replyTo ? { replyTo } : {}) },
    onDraftChange: (_text, images) => drafts.push(images.length),
    onCancel: () => {},
    onSubmit: () => {},
  }) as unknown as FakeEl;
  return { root, textarea: root.querySelector('textarea') as FakeEl & { placeholder: string }, drafts };
}

test('the composer asks for a comment or a reply and has no "Paste image" label', () => {
  const fresh = composer();
  assert.match(fresh.textarea.placeholder, /^Write a comment\.\.\./);
  assert.match(composer({ name: 'Sam' }).textarea.placeholder, /^Write a reply\.\.\./);
  assert.doesNotMatch(fresh.root.textContent, /paste image/i);
  assert.deepEqual(fresh.root.querySelectorAll('button').map((b) => b.getAttribute('aria-label') ?? b.textContent), ['Bullet list', 'Cancel', 'Post to Azure DevOps']);
});

test('a pasted image is still attached', () => {
  const globals = globalThis as unknown as { FileReader: unknown };
  const real = globals.FileReader;
  globals.FileReader = class {
    result = '';
    onload = () => {};
    readAsDataURL() {
      this.result = 'data:image/png;base64,aGk=';
      this.onload();
    }
  };
  try {
    const h = composer();
    const file = { name: 'shot.png', type: 'image/png', size: 2 };
    h.textarea.fire('paste', { clipboardData: { getData: () => '', items: [], files: [file] } });
    assert.deepEqual(h.drafts, [1]);
    assert.equal(h.root.querySelector('.sb-remote-image-chips')!.childNodes.length, 1);
  } finally {
    globals.FileReader = real;
  }
});
