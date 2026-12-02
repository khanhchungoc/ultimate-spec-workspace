import test from 'node:test';
import assert from 'node:assert/strict';
import {
  animateEnter,
  animateFolderCollapse,
  animateFolderExpand,
  animateScrollLeft,
  isMotionEnabled,
  pulseElement,
} from '../src/ui/motion.ts';

function withMockWindow(
  mockWindow: { matchMedia?: (query: string) => { matches: boolean } } | undefined,
  fn: () => void,
): void {
  const prev = (globalThis as { window?: unknown }).window;
  if (mockWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = mockWindow;
  }
  try {
    fn();
  } finally {
    if (prev === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prev;
    }
  }
}

test('isMotionEnabled returns true in headless/non-DOM environments', () => {
  withMockWindow(undefined, () => {
    assert.equal(isMotionEnabled(), true);
  });
  withMockWindow({}, () => {
    assert.equal(isMotionEnabled(), true);
  });
});

test('isMotionEnabled respects prefers-reduced-motion media query', () => {
  withMockWindow(
    {
      matchMedia: (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
      }),
    },
    () => {
      assert.equal(isMotionEnabled(), false);
    },
  );

  withMockWindow(
    {
      matchMedia: () => ({ matches: false }),
    },
    () => {
      assert.equal(isMotionEnabled(), true);
    },
  );
});

test('pulseElement runs tactile spring pulse with defaults and custom options', () => {
  const calls: Array<{ keyframes: unknown; options: unknown }> = [];
  const el = {
    animate(keyframes: unknown, options: unknown) {
      calls.push({ keyframes, options });
      return {} as Animation;
    },
  } as unknown as Element;

  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    pulseElement(el);
    pulseElement(el, { scale: 1.1, durationMs: 220 });
  });

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], {
    keyframes: { transform: ['scale(1)', 'scale(1.06)', 'scale(1)'] },
    options: {
      duration: 180,
      easing:
        'linear(0, 0.1021, 0.3124, 0.5352, 0.7235, 0.8616, 0.9511, 1.0018, 1.0252, 1.0315, 1.0288, 1.0223, 1.0152, 1.0092, 1)',
    },
  });
  assert.deepEqual(calls[1], {
    keyframes: { transform: ['scale(1)', 'scale(1.1)', 'scale(1)'] },
    options: {
      duration: 220,
      easing:
        'linear(0, 0.1021, 0.3124, 0.5352, 0.7235, 0.8616, 0.9511, 1.0018, 1.0252, 1.0315, 1.0288, 1.0223, 1.0152, 1.0092, 1)',
    },
  });
});

test('animateEnter runs enter animation with defaults and custom options', () => {
  const calls: Array<{ keyframes: unknown; options: unknown }> = [];
  const el = {
    animate(keyframes: unknown, options: unknown) {
      calls.push({ keyframes, options });
      return {} as Animation;
    },
  } as unknown as Element;

  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    animateEnter(el);
    animateEnter(el, { y: 8, durationMs: 200 });
  });

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], {
    keyframes: {
      opacity: [0, 1],
      transform: ['translateY(4px) scale(0.98)', 'translateY(0) scale(1)'],
    },
    options: {
      duration: 140,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  });
  assert.deepEqual(calls[1], {
    keyframes: {
      opacity: [0, 1],
      transform: ['translateY(8px) scale(0.98)', 'translateY(0) scale(1)'],
    },
    options: {
      duration: 200,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  });
});

test('pulseElement and animateEnter suppress animations under reduced motion', () => {
  let called = 0;
  const el = {
    animate() {
      called += 1;
      return {} as Animation;
    },
  } as unknown as Element;

  withMockWindow({ matchMedia: () => ({ matches: true }) }, () => {
    pulseElement(el);
    animateEnter(el);
  });

  assert.equal(called, 0);
});

test('pulseElement and animateEnter safely handle null, missing animate, and throwing animate', () => {
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    assert.doesNotThrow(() => {
      pulseElement(null);
      pulseElement(undefined);
      pulseElement({} as Element);
      animateEnter(null);
      animateEnter(undefined);
      animateEnter({} as Element);

      const throwingEl = {
        animate() {
          throw new Error('WAAPI unsupported');
        },
      } as unknown as Element;
      pulseElement(throwingEl);
      animateEnter(throwingEl);
    });
  });
});

test('animateScrollLeft jumps immediately under reduced motion and eases when motion enabled', () => {
  const el = { scrollLeft: 0 } as unknown as HTMLElement;
  withMockWindow({ matchMedia: () => ({ matches: true }) }, () => {
    animateScrollLeft(el, 120);
    assert.equal(el.scrollLeft, 120);
  });

  // Without requestAnimationFrame (headless), sets target directly
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    animateScrollLeft(el, 45);
    assert.equal(el.scrollLeft, 45);
  });
});

test('animateFolderExpand and animateFolderCollapse animate height/opacity and call onComplete', () => {
  const calls: Array<{ keyframes: unknown; options: unknown }> = [];
  const fakeAnim: { onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: () => void } = {
    onfinish: null,
    oncancel: null,
    cancel() {},
  };
  const el = {
    scrollHeight: 96,
    style: { overflow: '' },
    animate(keyframes: unknown, options: unknown) {
      calls.push({ keyframes, options });
      return fakeAnim as unknown as Animation;
    },
  } as unknown as HTMLElement;

  let completed = 0;
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    animateFolderExpand(el);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].keyframes, { height: ['0px', '96px'], opacity: [0, 1] });
    fakeAnim.onfinish?.();
    assert.equal(el.style.overflow, '');

    animateFolderCollapse(el, () => {
      completed += 1;
    });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].keyframes, { height: ['96px', '0px'], opacity: [1, 0] });
    fakeAnim.onfinish?.();
    assert.equal(completed, 1);
    assert.equal(el.style.overflow, '');
  });

  // Under reduced motion, collapse invokes onComplete immediately without animating
  withMockWindow({ matchMedia: () => ({ matches: true }) }, () => {
    animateFolderCollapse(el, () => {
      completed += 1;
    });
    assert.equal(calls.length, 2);
    assert.equal(completed, 2);
  });
});
