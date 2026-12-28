import test from 'node:test';
import assert from 'node:assert/strict';
import { attachPaneResize, clampPaneHeight, paneLimits } from '../src/ui/paneResize.ts';

test('a pane and its list both keep a minimum, unless the pane names the list minimum', () => {
  assert.deepEqual(paneLimits(600), { min: 110, max: 490 });
  assert.deepEqual(paneLimits(600, 0), { min: 110, max: 600 });
  assert.deepEqual(paneLimits(600, 40), { min: 110, max: 560 });
  assert.deepEqual(paneLimits(150, 0), { min: 75, max: 150 });
  assert.equal(clampPaneHeight(1000, 600), 490);
  assert.equal(clampPaneHeight(1000, 600, 0), 600);
});

test('no part of a row stays visible, and one arrow step leaves the full height', () => {
  assert.equal(clampPaneHeight(590, 600, 0), 600);
  assert.equal(clampPaneHeight(576, 600, 0), 576);
  // Other panes keep their exact height.
  assert.equal(clampPaneHeight(480, 600), 480);
});

test('a bar at the lower edge makes the pane higher downwards, by drag and by arrow, within the limits', () => {
  const run = (bottomEdge: boolean) => {
    const listeners = new Map<string, (e: unknown) => void>();
    const bar = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn), setPointerCapture() {}, releasePointerCapture() {} };
    let height = 240;
    let saved = 0;
    attachPaneResize(bar as unknown as HTMLElement, { classList: { add() {}, remove() {} } } as unknown as HTMLElement, {
      available: () => 600,
      current: () => height,
      set: (next) => (height = next),
      done: () => saved++,
      bottomEdge,
    });
    const fire = (type: string, event: Record<string, unknown>) => listeners.get(type)!({ button: 0, pointerId: 1, preventDefault() {}, ...event });
    const seen: number[] = [];
    const move = (clientY: number) => {
      fire('pointerdown', { clientY: 300 });
      fire('pointermove', { clientY });
      fire('pointerup', {});
      seen.push(height);
      height = 240;
    };
    move(350);
    move(250);
    move(2000);
    move(-2000);
    fire('keydown', { key: 'ArrowDown' });
    seen.push(height);
    fire('keydown', { key: 'ArrowUp' });
    fire('keydown', { key: 'ArrowUp' });
    seen.push(height);
    return { seen, saved };
  };
  assert.deepEqual(run(true), { seen: [290, 190, 490, 110, 264, 216], saved: 7 });
  // The bar at the upper edge of a pane works the other way round.
  assert.deepEqual(run(false), { seen: [190, 290, 110, 490, 216, 264], saved: 7 });
});
