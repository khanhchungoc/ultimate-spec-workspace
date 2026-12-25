import test from 'node:test';
import assert from 'node:assert/strict';
import { createStatusPill } from '../src/ui/statusPill.ts';

function makePill() {
  const anims: { frames: Record<string, unknown[]>; onfinish: (() => void) | null; cancelled: boolean; cancel(): void }[] = [];
  const el = {
    textContent: '',
    classList: { remove() {} },
    replaceChildren(...content: string[]) {
      this.textContent = content.join('');
    },
    animate(frames: Record<string, unknown[]>) {
      const anim = { frames, onfinish: null, cancelled: false, cancel() { this.cancelled = true; } };
      anims.push(anim);
      return anim;
    },
  };
  return { el, anims, pill: createStatusPill(el as unknown as HTMLElement) };
}

test('a first message does not pulse, a changed one does', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { el, anims, pill } = makePill();
  pill.show(['Saved'], 1500);
  assert.equal(anims.length, 0);
  pill.show(['Copied path'], 1500);
  assert.equal(el.textContent, 'Copied path');
  assert.ok(anims[0].frames.transform);
});

test('a message fades out before its text goes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { el, anims, pill } = makePill();
  pill.show(['Saved'], 1500);
  t.mock.timers.tick(1500);
  assert.equal(el.textContent, 'Saved');
  anims[0].onfinish!();
  assert.equal(el.textContent, '');
});

test('the same message again keeps its full time, and a new one stops the fade', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { anims, pill } = makePill();
  pill.show(['Saved'], 1500);
  t.mock.timers.tick(1000);
  pill.show(['Saved'], 1500);
  t.mock.timers.tick(1000);
  assert.equal(anims.filter((a) => a.frames.opacity).length, 0);
  t.mock.timers.tick(500);
  const fade = anims.find((a) => a.frames.opacity)!;
  pill.show(['Copied path'], 1500);
  assert.equal(fade.cancelled, true);
});

test('text that other code wrote stays, and an old message cannot remove a newer one', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { el, anims, pill } = makePill();
  const dismiss = pill.show(['Bookmark removed'], 5000);
  el.textContent = 'Snip copied as image';
  t.mock.timers.tick(5000);
  dismiss();
  assert.equal(el.textContent, 'Snip copied as image');
  assert.equal(anims.length, 0);
});
