import test from 'node:test';
import assert from 'node:assert/strict';
import { renderBlockHtml } from '../src/markdown/renderer.ts';
import { attachLeftTabInteraction, closeActiveMoveMenu, createLeftTabButton } from '../src/ui/leftMoveTab.ts';

function withMockDocument<T>(fn: () => T): T {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    addEventListener() {},
    removeEventListener() {},
    createElement(tag: string) {
      const attrs = new Map<string, string>();
      const listeners = new Map<string, Array<(ev: unknown) => void>>();
      const el = {
        tagName: tag.toUpperCase(),
        type: '',
        className: '',
        title: '',
        innerHTML: '',
        style: {},
        offsetWidth: 136,
        offsetHeight: 68,
        isConnected: true,
        append() {},
        remove() {},
        focus() {},
        getBoundingClientRect() {
          return { right: 20, top: 20 };
        },
        setAttribute(name: string, value: string) {
          attrs.set(name, String(value));
        },
        getAttribute(name: string) {
          return attrs.get(name) ?? null;
        },
        addEventListener(type: string, cb: (ev: unknown) => void) {
          const list = listeners.get(type) ?? [];
          list.push(cb);
          listeners.set(type, list);
        },
        removeEventListener(type: string, cb: (ev: unknown) => void) {
          const list = listeners.get(type) ?? [];
          listeners.set(
            type,
            list.filter((item) => item !== cb)
          );
        },
        dispatchEvent(ev: { type: string; stopPropagation?: () => void; preventDefault?: () => void }) {
          for (const cb of listeners.get(ev.type) ?? []) {
            cb(ev);
          }
        },
      };
      return el;
    },
  };
  try {
    return fn();
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
}

test('renderBlockHtml renders heading copy-link button with slugified data-heading-slug', () => {
  const html = renderBlockHtml({
    id: 'h-1',
    type: 'heading',
    depth: 2,
    startLine: 1,
    endLine: 1,
    raw: '## Auth & Token Flow',
  });

  assert.ok(html.includes('<div class="sb-heading-row">'));
  assert.ok(html.includes('<h2 class="spec-h2">Auth &amp; Token Flow</h2>'));
  assert.ok(
    html.includes(
      '</h2><button class="sb-heading-copy-btn sb-icon-btn" type="button" data-heading-slug="auth--token-flow" aria-label="Copy link to section" title="Copy link to section">'
    )
  );
  assert.ok(html.includes('<svg'));
});

test('move menu is mounted inside its themed root and closes normally', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { innerWidth: 800, innerHeight: 600 };
  try {
    withMockDocument(() => {
      const tabEl = createLeftTabButton('Block actions');
      const children: HTMLElement[] = [];
      const rootEl = {
        appendChild(el: HTMLElement) { children.push(el); },
        classList: { add() {}, remove() {} },
      } as unknown as HTMLElement;
      const detach = attachLeftTabInteraction({
        tabEl,
        rootEl,
        canMoveUp: () => true,
        canMoveDown: () => true,
        onMoveUp: () => {},
        onMoveDown: () => {},
        getDragPlan: () => null,
      });

      (tabEl as unknown as { dispatchEvent: (ev: unknown) => void }).dispatchEvent({
        type: 'click',
        stopPropagation() {},
      });
      assert.equal(children.length, 1);
      assert.equal(children[0].className, 'sb-menu sb-move-menu');
      assert.equal(tabEl.getAttribute('aria-expanded'), 'true');
      closeActiveMoveMenu();
      assert.equal(tabEl.getAttribute('aria-expanded'), 'false');
      detach();
    });
  } finally {
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('createLeftTabButton sets updated tooltip and attributes', () => {
  withMockDocument(() => {
    const btn = createLeftTabButton('Move block');
    assert.equal(btn.type, 'button');
    assert.equal(btn.className, 'sb-left-tab');
    assert.equal(btn.getAttribute('aria-label'), 'Move block');
    assert.equal(btn.getAttribute('aria-haspopup'), 'menu');
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    assert.equal(btn.title, 'Move block — Drag to move, click for actions');
    assert.ok(btn.innerHTML.includes('sb-left-tab-grip'));

    const extraBtn = createLeftTabButton('Section actions', 'sb-left-tab-section');
    assert.equal(extraBtn.className, 'sb-left-tab sb-left-tab-section');
    assert.equal(extraBtn.title, 'Section actions — Drag to move, click for actions');
  });
});

test('attachLeftTabInteraction calls onClickMenu on click and Enter/Space when provided', () => {
  withMockDocument(() => {
    const tabEl = createLeftTabButton('Block actions');
    const rootEl = { classList: { add() {}, remove() {} } } as unknown as HTMLElement;
    const calls: HTMLButtonElement[] = [];

    const detach = attachLeftTabInteraction({
      tabEl,
      rootEl,
      canMoveUp: () => true,
      canMoveDown: () => true,
      onMoveUp: () => {},
      onMoveDown: () => {},
      getDragPlan: () => null,
      onClickMenu: (el) => calls.push(el),
    });

    (tabEl as unknown as { dispatchEvent: (ev: unknown) => void }).dispatchEvent({
      type: 'click',
      stopPropagation() {},
    });
    (tabEl as unknown as { dispatchEvent: (ev: unknown) => void }).dispatchEvent({
      type: 'keydown',
      key: 'Enter',
      preventDefault() {},
      stopPropagation() {},
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0], tabEl);
    assert.equal(calls[1], tabEl);

    detach();
  });
});
