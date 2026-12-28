import test from 'node:test';
import assert from 'node:assert/strict';
import { moveMenuFocus, placeBelow, watchPopup } from '../src/ui/popup.ts';

type Box = { left: number; right: number; top: number; bottom: number };
/** The place of a 200 x 100 menu for a button in an 800 x 600 window. */
function place(button: Box, align: 'left' | 'right') {
  const menu = { style: {} as Record<string, string>, getBoundingClientRect: () => ({ width: 200, height: 100 }) };
  const anchor = { ownerDocument: { defaultView: { innerWidth: 800, innerHeight: 600 } }, getBoundingClientRect: () => button };
  placeBelow(menu as unknown as HTMLElement, anchor as unknown as HTMLElement, align, { width: 1, height: 1 });
  return [menu.style.left, menu.style.top];
}

test('a menu goes below its button, above it when there is no room, and stays in the window', () => {
  assert.deepEqual(place({ left: 300, right: 330, top: 10, bottom: 40 }, 'left'), ['300px', '44px']);
  assert.deepEqual(place({ left: 300, right: 330, top: 10, bottom: 40 }, 'right'), ['130px', '44px']);
  assert.deepEqual(place({ left: 300, right: 330, top: 550, bottom: 580 }, 'left'), ['300px', '446px']);
  assert.deepEqual(place({ left: 790, right: 800, top: 10, bottom: 40 }, 'left'), ['592px', '44px']);
  assert.deepEqual(place({ left: 0, right: 20, top: 10, bottom: 40 }, 'right'), ['8px', '44px']);
});

test('arrow keys, Home and End move the focus and wrap around', () => {
  const focused: number[] = [];
  const items = [0, 1, 2].map((i) => ({ focus: () => focused.push(i) })) as unknown as HTMLElement[];
  const press = (key: string, current: number) => moveMenuFocus({ key, preventDefault() {} } as KeyboardEvent, items, current);
  press('ArrowDown', -1);
  press('ArrowDown', 2);
  press('ArrowUp', 0);
  press('Home', 2);
  press('End', 0);
  assert.deepEqual(focused, [0, 0, 2, 0, 2]);
  assert.equal(press('a', 0), false);
});

test('Escape gives the focus back, Tab and a press outside do not, and the cleanup removes every listener', () => {
  const listeners = new Map<string, (e: unknown) => void>();
  const target = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  };
  const inner = {};
  const menu = { contains: (node: unknown) => node === inner };
  const closed: boolean[] = [];
  const stop = watchPopup({
    doc: { ...target, defaultView: target, activeElement: null } as unknown as Document,
    inside: [menu as unknown as HTMLElement, null],
    close: (restore) => closed.push(restore),
    items: () => [],
    closeOnLeave: true,
  });
  const fire = (type: string, event: Record<string, unknown>) => listeners.get(type)!({ preventDefault() {}, stopPropagation() {}, ...event });
  fire('pointerdown', { target: inner });
  assert.deepEqual(closed, []);
  fire('pointerdown', { target: {} });
  fire('keydown', { key: 'Escape' });
  fire('keydown', { key: 'Tab' });
  fire('focusin', { target: {} });
  fire('blur', {});
  assert.deepEqual(closed, [false, true, false, false, false]);
  stop();
  assert.equal(listeners.size, 0);
});

test('a panel stays open on Tab and on a press in what it opened', () => {
  const listeners = new Map<string, (e: unknown) => void>();
  const doc = {
    defaultView: null,
    activeElement: null,
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    removeEventListener: () => {},
  };
  const dialog = {};
  let closed = 0;
  watchPopup({
    doc: doc as unknown as Document,
    inside: [],
    close: () => closed++,
    items: () => [],
    keepOnTab: true,
    keepOpen: (target) => target === (dialog as Element),
  });
  listeners.get('keydown')!({ key: 'Tab', defaultPrevented: false });
  listeners.get('pointerdown')!({ target: dialog });
  assert.equal(closed, 0);
  listeners.get('pointerdown')!({ target: {} });
  assert.equal(closed, 1);
});

test('a press in a preview frame closes the menu: the window loses the focus to the frame', async () => {
  const listeners = new Map<string, () => void>();
  const view = {
    addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  };
  const inner = { tagName: 'IFRAME' };
  const doc = { defaultView: view, activeElement: null as unknown, addEventListener() {}, removeEventListener() {} };
  const closed: boolean[] = [];
  const stop = watchPopup({
    doc: doc as unknown as Document,
    inside: [{ contains: (node: unknown) => node === inner } as unknown as HTMLElement],
    close: (restore) => closed.push(restore),
    items: () => [],
  });
  const blur = async (active: unknown) => {
    doc.activeElement = active;
    listeners.get('blur')!();
    await new Promise((done) => setTimeout(done, 5));
  };
  await blur({ tagName: 'BODY' }); // Another window or tab.
  await blur(inner);
  assert.deepEqual(closed, []);
  await blur({ tagName: 'IFRAME' });
  assert.deepEqual(closed, [false]);
  stop();
  assert.equal(listeners.has('blur'), false);
});
