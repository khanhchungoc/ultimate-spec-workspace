import test from 'node:test';
import assert from 'node:assert/strict';
import type { RemoteCliStatus, RemoteCommentsConfig, RemoteCommentsFetchResult, RemoteTicketRef } from '../../shared/src/remoteComments.ts';
import type { RemoteCommentPostPayload, RemoteImageFetchResult } from '../../shared/src/remoteCommentsReply.ts';
import type { StorageAdapter } from '../src/adapter.ts';
import type { SpecCommentItem } from '../src/markdown/comments.ts';
import type { SpecModel } from '../src/specView.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createRemoteCommentsFeature } from '../src/ui/remoteCommentsFeature.ts';
import { createRemoteCommentsComposer } from '../src/ui/remoteCommentsComposer.ts';
import { hydrateRemoteInlineImages } from '../src/ui/remoteCommentsInlineImages.ts';
import { createFakeDocument, FakeEl } from './fakeDom.ts';

const SPEC = 'specs/a.md';
const OTHER = 'specs/b.md';
const NON_SPEC = 'notes/plain.md';
const WITH_TICKET = '---\nado: https://dev.azure.com/acme/Rooms/_workitems/edit/7\n---\n# A\n';

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const fileComment = (status: 'open' | 'resolved' = 'open') => ({ status }) as SpecCommentItem;
const remoteComment = (id: string, bodyText: string, parentId?: string) => ({
  id,
  ...(parentId ? { parentId } : {}),
  author: 'Sam',
  createdAt: '2026-01-01T00:00:00Z',
  bodyHtml: '',
  bodyText,
  images: [],
});

interface Options {
  status?: Partial<RemoteCliStatus>;
  fetch?: (ticket: RemoteTicketRef) => Promise<RemoteCommentsFetchResult>;
  post?: (payload: RemoteCommentPostPayload) => Promise<{ ok: boolean; errorMessage?: string }>;
  platform?: 'ado' | 'disabled';
  collapsed?: boolean;
  eligible?: () => boolean;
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
  session.settings = {
    ...session.settings,
    remoteComments: {
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.collapsed !== undefined ? { collapsed: options.collapsed } : {}),
    },
  };
  let statusCalls = 0;
  const fetches: Array<{ forceRefresh?: boolean } | undefined> = [];
  const posted: RemoteCommentPostPayload[] = [];
  const saved: RemoteCommentsConfig[] = [];
  const adapter = {
    capabilities: { remoteComments: true },
    remoteComments: {
      checkStatus: async () => {
        statusCalls += 1;
        return { platform: 'ado', installed: true, extensionInstalled: true, authenticated: true, ...options.status };
      },
      fetchComments: (ticket: RemoteTicketRef, opts?: { forceRefresh?: boolean }) => {
        fetches.push(opts);
        return options.fetch?.(ticket) ?? Promise.resolve({ ok: true, ticket, fetchedAt: '', comments: [] });
      },
      runAction: async () => ({ ok: true, openedTerminal: true }),
      postComment: async (payload: RemoteCommentPostPayload) => {
        posted.push(payload);
        return options.post ? options.post(payload) : { ok: true };
      },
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
    ...(options.eligible ? { isDocBottomEligible: options.eligible } : {}),
    saveSettings: () => saved.push(session.settings.remoteComments!),
    showStatus: () => {},
  });
  feature.mountHosts(pane as unknown as HTMLElement);
  const sync = (comments: SpecCommentItem[] = []) => feature.syncWithLocal(() => {}, null, comments);
  const headerIn = (root: FakeEl, label: string) =>
    root.querySelectorAll('.sb-cs-header').find((h) => h.querySelector('.sb-cs-label')!.textContent === label)!;
  const expandedIn = (root: FakeEl, label: string) =>
    headerIn(root, label).querySelector('.sb-cs-toggle')!.getAttribute('aria-expanded') === 'true';
  const toggleIn = (root: FakeEl, label: string) => headerIn(root, label).querySelector('.sb-cs-toggle')!.click();
  const buttonIn = (root: FakeEl, name: string) =>
    root.querySelectorAll('button').find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  return {
    session,
    feature,
    pane,
    doc,
    sync,
    header: (label: string) => headerIn(pane, label),
    expanded: (label: string) => expandedIn(pane, label),
    toggle: (label: string) => toggleIn(pane, label),
    headerIn,
    expandedIn,
    toggleIn,
    buttonIn,
    button: (name: string) =>
      pane.querySelectorAll('button').concat(doc.body.querySelectorAll('button'))
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!,
    statusCalls: () => statusCalls,
    fetches,
    posted,
    saved,
    focus: () => onFocus(),
  };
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

test('panel and doc-bottom share one checkStatus and one fetchComments call', async () => {
  const h = harness({
    platform: 'ado',
    fetch: async (ticket) => ({ ok: true, ticket, fetchedAt: '', comments: [remoteComment('1', 'Hello from ticket')] }),
  });
  const bottom = h.feature.docHost(true) as unknown as FakeEl;
  assert.ok(bottom);
  h.sync();
  await flush();
  assert.equal(h.statusCalls(), 1);
  assert.equal(h.fetches.length, 1);
  assert.match(h.pane.querySelector('.sb-remote-comment-body')!.innerHTML, /Hello from ticket/);
  assert.match(bottom.querySelector('.sb-remote-comment-body')!.innerHTML, /Hello from ticket/);
});

test('panel and doc-bottom mirror platform picker and disabled state with Enable button', async () => {
  const picker = harness();
  const pickerBottom = picker.feature.docHost(true) as unknown as FakeEl;
  picker.sync();
  await flush();
  assert.match(picker.pane.textContent, /Show comments from your backlog platform/);
  assert.match(pickerBottom.textContent, /Show comments from your backlog platform/);

  const disabled = harness({ platform: 'disabled' });
  const disabledBottom = disabled.feature.docHost(true) as unknown as FakeEl;
  disabled.sync();
  await flush();
  assert.match(disabled.pane.textContent, /Remote backlog comments disabled/);
  assert.match(disabledBottom.textContent, /Remote backlog comments disabled/);

  disabled.buttonIn(disabledBottom, 'Enable').click();
  await flush();
  assert.match(disabled.pane.textContent, /Show comments from your backlog platform/);
  assert.match(disabledBottom.textContent, /Show comments from your backlog platform/);
});

test('doc-bottom starts expanded even when panel is collapsed and toggles independently', async () => {
  const h = harness({
    platform: 'ado',
    collapsed: true,
    fetch: async (ticket) => ({ ok: true, ticket, fetchedAt: '', comments: [remoteComment('1', 'Note')] }),
  });
  const bottom = h.feature.docHost(true) as unknown as FakeEl;
  h.sync();
  await flush();
  assert.equal(h.statusCalls(), 1);
  assert.equal(h.fetches.length, 1);
  assert.equal(h.expanded('Azure DevOps'), false);
  assert.equal(h.expandedIn(bottom, 'Azure DevOps'), true);

  // Expanding panel and collapsing doc-bottom keeps panel expanded and avoids saving config.collapsed.
  h.toggle('Azure DevOps');
  assert.equal(h.expanded('Azure DevOps'), true);
  assert.equal(h.saved.length, 1);
  h.toggleIn(bottom, 'Azure DevOps');
  assert.equal(h.expandedIn(bottom, 'Azure DevOps'), false);
  assert.equal(h.expanded('Azure DevOps'), true);
  assert.equal(h.saved.length, 1);

  // Collapsing panel leaves doc-bottom unchanged.
  h.toggleIn(bottom, 'Azure DevOps');
  h.toggle('Azure DevOps');
  assert.equal(h.expanded('Azure DevOps'), false);
  assert.equal(h.expandedIn(bottom, 'Azure DevOps'), true);
});

test('clicking + in doc-bottom opens composer only there and posting syncs both hosts', async () => {
  const items = [remoteComment('1', 'First')];
  const h = harness({
    platform: 'ado',
    fetch: async (ticket) => ({ ok: true, ticket, fetchedAt: '', comments: [...items] }),
    post: async (payload) => {
      items.push(remoteComment('2', payload.markdown));
      return { ok: true };
    },
  });
  const bottom = h.feature.docHost(true) as unknown as FakeEl;
  h.sync();
  await flush();

  h.buttonIn(bottom, 'Add comment').click();
  assert.ok(bottom.querySelector('.sb-remote-composer'));
  assert.equal(h.pane.querySelector('.sb-remote-composer'), null);

  const textarea = bottom.querySelector('textarea')!;
  textarea.value = 'Second comment';
  textarea.fire('input');
  h.buttonIn(bottom, 'Post to Azure DevOps').click();
  await flush();

  assert.equal(h.posted.length, 1);
  assert.equal(h.posted[0].markdown, 'Second comment');
  assert.equal(bottom.querySelector('.sb-remote-composer'), null);
  assert.deepEqual(
    h.pane.querySelectorAll('.sb-remote-comment-body').map((b) => b.innerHTML),
    ['<p>First</p>', '<p>Second comment</p>']
  );
  assert.deepEqual(
    bottom.querySelectorAll('.sb-remote-comment-body').map((b) => b.innerHTML),
    ['<p>First</p>', '<p>Second comment</p>']
  );
});

test('doc-bottom respects Compare view, non-Spec tabs, and non-spec Markdown', async () => {
  let eligible = true;
  const h = harness({
    platform: 'ado',
    eligible: () => eligible,
    fetch: async (ticket) => ({ ok: true, ticket, fetchedAt: '', comments: [remoteComment('1', 'Ticket note')] }),
  });
  assert.equal(h.feature.docHost(false), null);
  const bottom = h.feature.docHost(true) as unknown as FakeEl;
  h.sync();
  await flush();
  assert.equal(bottom.hidden, false);
  assert.ok(bottom.querySelector('.sb-remote-comments'));

  eligible = false;
  h.feature.syncDocBottom();
  assert.equal(bottom.hidden, true);
  assert.equal(bottom.querySelector('.sb-remote-comments'), null);
  assert.ok(h.pane.querySelector('.sb-remote-comments'));

  eligible = true;
  h.feature.syncDocBottom();
  await flush();
  assert.equal(bottom.hidden, false);
  assert.ok(bottom.querySelector('.sb-remote-comments'));
  assert.equal(h.fetches.length, 1);

  h.session.activePath = NON_SPEC;
  assert.equal(h.feature.docHost(true), null);
});

test('hydrateRemoteInlineImages dedupes simultaneous image fetches with shared inFlight map', async () => {
  const doc = createFakeDocument();
  let fetchCalls = 0;
  let resolveFetch!: (res: RemoteImageFetchResult) => void;
  const fetchImage = () => {
    fetchCalls += 1;
    return new Promise<RemoteImageFetchResult>((resolve) => { resolveFetch = resolve; });
  };
  const makeHost = () => {
    const bodyEl = doc.createElement('div');
    const placeholder = doc.createElement('span') as FakeEl & { replaceWith: (node: FakeEl) => void };
    placeholder.setAttribute('data-remote-img', 'tok-1');
    placeholder.replaceWith = (node: FakeEl) => { bodyEl.replaceChildren(node); };
    bodyEl.appendChild(placeholder);
    bodyEl.querySelectorAll = (sel: string) =>
      sel === '[data-remote-img]' ? [placeholder] : FakeEl.prototype.querySelectorAll.call(bodyEl, sel);
    return bodyEl;
  };
  const ticket: RemoteTicketRef = { platform: 'ado', id: '7', url: 'https://dev.azure.com/acme/Rooms/_workitems/edit/7' };
  const comment = {
    ...remoteComment('1', ''),
    images: [{ token: 'tok-1', attachmentId: 'att-1', alt: 'Diagram' }],
  };
  const cache = new Map<string, string | null>();
  const inFlight = new Map<string, Promise<string | null>>();
  const host1 = makeHost();
  const host2 = makeHost();

  hydrateRemoteInlineImages({
    bodyEl: host1 as unknown as HTMLElement,
    ticket,
    comment,
    cache,
    inFlight,
    fetchImage,
    openExternalUrl: () => {},
  });
  hydrateRemoteInlineImages({
    bodyEl: host2 as unknown as HTMLElement,
    ticket,
    comment,
    cache,
    inFlight,
    fetchImage,
    openExternalUrl: () => {},
  });
  assert.equal(fetchCalls, 1);

  resolveFetch({ ok: true, dataUrl: 'data:image/png;base64,aGk=' });
  await flush();
  assert.equal(inFlight.size, 0);
  assert.equal((host1.querySelector('.sb-remote-inline-img') as (FakeEl & { src?: string }) | null)?.src, 'data:image/png;base64,aGk=');
  assert.equal((host2.querySelector('.sb-remote-inline-img') as (FakeEl & { src?: string }) | null)?.src, 'data:image/png;base64,aGk=');
});
