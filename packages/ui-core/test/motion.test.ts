import test from 'node:test';
import assert from 'node:assert/strict';
import {
  animateFolderCollapse,
  animateFolderExpand,
  fadeInContent,
  highlightElement,
  isMotionEnabled,
  jumpBehavior,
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

test('isMotionEnabled follows the reduced motion class that VS Code sets on the page', () => {
  const body = (names: string[]) => ({ classList: { contains: (name: string) => names.includes(name) } });
  const win = (names: string[]) => ({ matchMedia: () => ({ matches: false }), document: { body: body(names) } });
  withMockWindow(win(['vscode-dark', 'vscode-reduce-motion']), () => assert.equal(isMotionEnabled(), false));
  withMockWindow(win(['vscode-dark']), () => assert.equal(isMotionEnabled(), true));
});

test('jumpBehavior scrolls to a near target and shows a far one at once', () => {
  const at = (top: number) =>
    ({ ownerDocument: { defaultView: { innerHeight: 800 } }, getBoundingClientRect: () => ({ top }) }) as unknown as Element;
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    assert.equal(jumpBehavior(at(900)), 'smooth');
    assert.equal(jumpBehavior(at(-900)), 'smooth');
    assert.equal(jumpBehavior(at(1300)), 'instant');
    assert.equal(jumpBehavior(at(-20000)), 'instant');
  });
  withMockWindow({ matchMedia: () => ({ matches: true }) }, () => assert.equal(jumpBehavior(at(100)), 'instant'));
});

test('with reduced motion the jump highlight stays, because it does not move, and the file fade does not run', () => {
  let calls = 0;
  let frames: unknown;
  const el = { animate: (next: unknown) => { calls += 1; frames = next; return {}; } } as unknown as Element;
  withMockWindow({ matchMedia: () => ({ matches: true }) }, () => {
    fadeInContent(el, { rise: true });
    assert.equal(calls, 0);
    highlightElement(el);
    assert.equal(calls, 1);
  });
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => fadeInContent(el));
  assert.equal(calls, 2);
  // A move would shift the scroll place of a file, which is measured during the fade.
  assert.deepEqual(Object.keys(frames as object), ['opacity']);
  assert.doesNotThrow(() => highlightElement(null));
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

test('pulseElement suppresses animations under reduced motion', () => {
  let called = 0;
  const el = {
    animate() {
      called += 1;
      return {} as Animation;
    },
  } as unknown as Element;

  withMockWindow({ matchMedia: () => ({ matches: true }) }, () => {
    pulseElement(el);
  });

  assert.equal(called, 0);
});

test('pulseElement safely handles null, missing animate, and throwing animate', () => {
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    assert.doesNotThrow(() => {
      pulseElement(null);
      pulseElement(undefined);
      pulseElement({} as Element);

      const throwingEl = {
        animate() {
          throw new Error('WAAPI unsupported');
        },
      } as unknown as Element;
      pulseElement(throwingEl);
    });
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

  let expanded = 0;
  let completed = 0;
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    animateFolderExpand(el, {
      onComplete: () => {
        expanded += 1;
      },
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].keyframes, { height: ['0px', '96px'], opacity: [0, 1] });
    fakeAnim.onfinish?.();
    assert.equal(expanded, 1);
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

  // Under reduced motion, expand and collapse invoke onComplete immediately without animating
  withMockWindow({ matchMedia: () => ({ matches: true }) }, () => {
    animateFolderExpand(el, {
      onComplete: () => {
        expanded += 1;
      },
    });
    animateFolderCollapse(el, () => {
      completed += 1;
    });
    assert.equal(calls.length, 2);
    assert.equal(expanded, 2);
    assert.equal(completed, 2);
  });
});

test('animateFolderExpand uses compositor-only animation and animateFolderCollapse completes immediately for tall folders', () => {
  const calls: Array<{ keyframes: unknown; options: unknown }> = [];
  const fakeAnim: { onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: () => void } = {
    onfinish: null,
    oncancel: null,
    cancel() {},
  };
  const el = {
    scrollHeight: 1600,
    style: { overflow: '', willChange: '' },
    animate(keyframes: unknown, options: unknown) {
      calls.push({ keyframes, options });
      return fakeAnim as unknown as Animation;
    },
  } as unknown as HTMLElement;

  let expanded = 0;
  let collapsed = 0;
  withMockWindow({ matchMedia: () => ({ matches: false }) }, () => {
    animateFolderExpand(el, {
      onComplete: () => {
        expanded += 1;
      },
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].keyframes, {
      opacity: [0, 1],
      transform: ['translateY(-4px)', 'translateY(0px)'],
    });
    assert.equal(el.style.overflow, '');
    assert.equal(el.style.willChange, 'opacity, transform');
    fakeAnim.onfinish?.();
    assert.equal(expanded, 1);
    assert.equal(el.style.willChange, '');

    animateFolderCollapse(el, () => {
      collapsed += 1;
    });
    assert.equal(calls.length, 1);
    assert.equal(collapsed, 1);
  });
});

