import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppSession } from '../src/ui/appSession.ts';
import { attachDropResize } from '../src/ui/columnDropResize.ts';
import { StubEl } from './stubDom.ts';

/** A dropdown 300 px tall by its content, in a window with 600 px of room. */
function mount(folderDropHeight?: number, room = 600) {
  const made: StubEl[] = [];
  const el = new StubEl({ createElement: () => made[made.push(new StubEl()) - 1] });
  el.offsetHeight = 300;
  const session = { settings: { folderDropHeight } } as unknown as AppSession;
  const log: string[] = [];
  const resize = attachDropResize(el as unknown as HTMLElement, session, {
    room: () => room,
    save: () => log.push(`save:${session.settings.folderDropHeight}`),
    reset: () => log.push('reset'),
  });
  resize.apply();
  const fire = (type: string, clientY = 0) => made[0].fire(type, { button: 0, pointerId: 1, clientY, preventDefault() {} });
  return { el, session, log, fire };
}

test('a chosen height stays between 180 px and the room, and 0 or none fits the content', () => {
  assert.equal(mount(450).el.style.height, '450px');
  assert.equal(mount(5000).el.style.height, '600px');
  assert.equal(mount(20).el.style.height, '180px');
  assert.equal(mount(450, 160).el.style.height, '160px');
  assert.equal(mount(0).el.style.height, '');
  assert.equal(mount().el.style.height, '');
});

test('a press alone saves nothing, a drag saves, and a double-click resets', () => {
  const m = mount();
  m.fire('pointerdown', 300);
  m.fire('pointerup', 300);
  assert.deepEqual(m.log, []);
  assert.equal(m.session.settings.folderDropHeight, undefined);

  m.fire('pointerdown', 300);
  m.fire('pointermove', 400);
  m.fire('pointerup', 400);
  assert.equal(m.el.style.height, '400px');
  assert.deepEqual(m.log, ['save:400']);

  m.fire('dblclick');
  assert.equal(m.el.style.height, '');
  assert.deepEqual(m.log, ['save:400', 'reset', 'save:0']);
});
