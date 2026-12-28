import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppSession } from '../src/ui/appSession.ts';
import { appToolbarHtml } from '../src/ui/appToolbarHtml.ts';
import { createFolderPane, folderColumnSettings } from '../src/ui/folderPane.ts';

type Handler = (e: unknown) => void;
function element(extra: Record<string, unknown> = {}) {
  const listeners = new Map<string, Handler>();
  const attrs = new Map<string, string>();
  return {
    listeners,
    attrs,
    hidden: false,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener: (type: string, fn: Handler) => listeners.set(type, fn),
    setAttribute: (name: string, value: string) => attrs.set(name, value),
    setPointerCapture() {},
    releasePointerCapture() {},
    ...extra,
  };
}

/** A window of the given height, with a toolbar of 40 px. */
function mount(settings: Record<string, unknown>, innerHeight = 800) {
  const bar = element();
  const button = element();
  const vars: Record<string, string> = {};
  const windowListeners = new Map<string, Handler>();
  const win = { innerHeight, addEventListener: (type: string, fn: Handler) => windowListeners.set(type, fn) };
  const rootEl = element({
    ownerDocument: { defaultView: win, createElement: () => element({ firstElementChild: bar }) },
    style: { setProperty: (name: string, value: string) => (vars[name] = value) },
    querySelector: () => button,
  });
  const session = { settings } as unknown as AppSession;
  let saves = 0;
  const pane = createFolderPane(session, {
    rootEl: rootEl as unknown as HTMLElement,
    toolbarEl: element({ offsetHeight: 40, after() {} }) as unknown as HTMLElement,
    save: () => saves++,
    moved() {},
    toggle() {},
    settings() {},
  });
  return {
    pane,
    session,
    bar,
    button,
    win,
    height: () => vars['--sb-folder-pane-height'],
    saves: () => saves,
    resize: () => windowListeners.get('resize')!({}),
    fire: (type: string, event: Record<string, unknown> = {}) => bar.listeners.get(type)!({ button: 0, pointerId: 1, preventDefault() {}, ...event }),
  };
}

test('the pane takes 240 px when no usable height is saved', () => {
  for (const folderPaneHeight of [undefined, null, '500', NaN, Infinity]) {
    const { pane, height } = mount({ folderPaneHeight });
    pane.show(true);
    assert.equal(height(), '240px', String(folderPaneHeight));
  }
});

test('a saved height stays at least 110 px and leaves 160 px to the document, without a new save', () => {
  const shown = (folderPaneHeight: number) => {
    const m = mount({ folderPaneHeight });
    m.pane.show(true);
    assert.equal(m.saves(), 0);
    assert.deepEqual(m.session.settings, { folderPaneHeight });
    return m.height();
  };
  assert.equal(shown(300), '300px');
  assert.equal(shown(5), '110px');
  // 800 - 40 (toolbar) - 160 (document).
  assert.equal(shown(5000), '600px');

  // A smaller window clamps the shown height only: the saved one comes back with a larger window.
  const m = mount({ folderPaneHeight: 500 });
  m.pane.show(true);
  m.win.innerHeight = 500;
  m.resize();
  assert.equal(m.height(), '300px');
  m.win.innerHeight = 800;
  m.resize();
  assert.equal(m.height(), '500px');
});

test('a drag, an arrow key and a double-click save the height, and the pin is saved and shown', () => {
  const m = mount({});
  m.pane.show(true);
  m.fire('pointerdown', { clientY: 280 });
  m.fire('pointermove', { clientY: 340 });
  assert.equal(m.saves(), 0);
  m.fire('pointerup');
  assert.equal(m.session.settings.folderPaneHeight, 300);
  m.fire('keydown', { key: 'ArrowDown' });
  assert.equal(m.session.settings.folderPaneHeight, 324);
  assert.equal(m.bar.attrs.get('aria-valuenow'), '324');
  m.bar.listeners.get('dblclick')!({});
  assert.equal(m.session.settings.folderPaneHeight, 240);
  assert.equal(m.height(), '240px');

  assert.equal(m.pane.pinned(), false);
  m.pane.setPinned(true);
  assert.equal(m.session.settings.folderPanePinned, true);
  assert.equal(m.button.attrs.get('aria-pressed'), 'true');
  assert.equal(m.pane.pinned(), true);
  m.pane.setPinned(false);
  assert.equal(m.session.settings.folderPanePinned, false);
  assert.equal(m.button.attrs.get('aria-pressed'), 'false');
  assert.equal(m.saves(), 5);
});

test('the pin button is hidden for now, so a saved pin shows no pane', () => {
  assert.match(appToolbarHtml(false, false), /id="sb-folder-pane-btn" type="button" hidden /);
  const m = mount({ folderPanePinned: true });
  m.button.hidden = true;
  assert.equal(m.pane.pinned(), false);
});

test('changed settings keep the folder column values that they lack, and take a height of 0', () => {
  const current = { fontSize: 'medium' as const, folderPanePinned: true, folderPaneHeight: 300, folderDropHeight: 500 };
  assert.deepEqual(folderColumnSettings({ fontSize: 'medium' }, current), { folderPanePinned: true, folderPaneHeight: 300, folderDropHeight: 500 });
  assert.equal(folderColumnSettings({ fontSize: 'medium', folderDropHeight: 0 }, current).folderDropHeight, 0);
});
