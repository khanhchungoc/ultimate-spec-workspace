const SPRING_PULSE_EASING =
  'linear(0, 0.1021, 0.3124, 0.5352, 0.7235, 0.8616, 0.9511, 1.0018, 1.0252, 1.0315, 1.0288, 1.0223, 1.0152, 1.0092, 1)';
const ENTER_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** False when the system, or VS Code (`workbench.reduceMotion`), asks for less motion. */
export function isMotionEnabled(): boolean {
  try {
    if (typeof window !== 'undefined' && window.document?.body?.classList?.contains('vscode-reduce-motion')) {
      return false;
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return true;
  }
}

export function pulseElement(
  el: Element | null | undefined,
  opts?: { scale?: number; durationMs?: number },
): void {
  if (!el || !isMotionEnabled() || typeof el.animate !== 'function') {
    return;
  }

  const scale = opts?.scale ?? 1.06;
  const duration = opts?.durationMs ?? 180;

  try {
    el.animate(
      { transform: ['scale(1)', `scale(${scale})`, 'scale(1)'] },
      { duration, easing: SPRING_PULSE_EASING },
    );
  } catch {
    // Ignore WAAPI errors in unsupported or detached environments
  }
}

/** A near target scrolls smoothly. A far one shows at once: a long smooth scroll takes more than a second. */
export function jumpBehavior(target: Element): ScrollBehavior {
  if (!isMotionEnabled()) return 'instant';
  const viewHeight = target.ownerDocument?.defaultView?.innerHeight || 800;
  return Math.abs(target.getBoundingClientRect().top) > viewHeight * 1.5 ? 'instant' : 'smooth';
}

/** Tints the target of a jump for a moment. No movement, so it also runs with reduced motion. */
export function highlightElement(el: Element | null | undefined): void {
  if (typeof el?.animate !== 'function') return;
  const tint = 'color-mix(in srgb, var(--sb-accent) 24%, transparent)';
  const ring = `0 0 0 4px ${tint}`;
  // The tint holds first, so that it is still there when a smooth scroll arrives.
  el.animate(
    [
      { backgroundColor: tint, boxShadow: ring },
      { backgroundColor: tint, boxShadow: ring, offset: 0.35, easing: 'ease-out' },
      {},
    ],
    { duration: 1200 },
  );
}

/**
 * Another file or page is in the tab now, and eases in. The curve is softer than ENTER_EASING, which is almost
 * done after four frames: nobody sees that on a whole page. Opacity only: a move makes the page scroll a little,
 * which closes a menu that is open, and shifts the scroll place that is measured while this runs.
 */
export function fadeInContent(el: Element): void {
  if (!isMotionEnabled() || typeof el.animate !== 'function') return;
  el.animate({ opacity: [0.2, 1] }, { duration: 220, easing: 'ease-out' });
}

/** Fades the element out, then calls `done`. A later `cancel()` on the result keeps the element. */
export function fadeOut(el: Element, done: () => void): Animation | null {
  if (!isMotionEnabled() || typeof el.animate !== 'function') {
    done();
    return null;
  }
  const anim = el.animate({ opacity: [1, 0] }, { duration: 140, easing: ENTER_EASING });
  anim.onfinish = done;
  return anim;
}

const folderAnimations = new WeakMap<HTMLElement, Animation>();
const MAX_HEIGHT_ANIM_PX = 480;

export function animateFolderExpand(
  el: HTMLElement | null | undefined,
  opts?: { durationMs?: number; onComplete?: () => void },
): void {
  if (!el || !isMotionEnabled() || typeof el.animate !== 'function') {
    opts?.onComplete?.();
    return;
  }
  folderAnimations.get(el)?.cancel();
  const targetHeight = el.scrollHeight;
  if (targetHeight <= 0) {
    opts?.onComplete?.();
    return;
  }

  const largeSubtree = targetHeight > MAX_HEIGHT_ANIM_PX;
  const duration = opts?.durationMs ?? (largeSubtree ? 150 : 190);
  if (!largeSubtree) {
    el.style.overflow = 'hidden';
  }
  el.style.willChange = largeSubtree ? 'opacity, transform' : 'height, opacity';
  try {
    const keyframes = largeSubtree
      ? {
          opacity: [0, 1],
          transform: ['translateY(-4px)', 'translateY(0px)'],
        }
      : {
          height: ['0px', `${targetHeight}px`],
          opacity: [0, 1],
        };
    const anim = el.animate(keyframes, { duration, easing: ENTER_EASING });
    folderAnimations.set(el, anim);
    let done = false;
    const cleanup = () => {
      el.style.overflow = '';
      el.style.willChange = '';
    };
    const finish = () => {
      if (done) return;
      done = true;
      if (folderAnimations.get(el) === anim) {
        folderAnimations.delete(el);
      }
      cleanup();
      opts?.onComplete?.();
    };
    anim.onfinish = finish;
    anim.oncancel = () => {
      if (folderAnimations.get(el) === anim) {
        folderAnimations.delete(el);
      }
      cleanup();
    };
  } catch {
    el.style.overflow = '';
    el.style.willChange = '';
    opts?.onComplete?.();
  }
}

export function animateFolderCollapse(
  el: HTMLElement | null | undefined,
  onComplete: () => void,
  opts?: { durationMs?: number },
): void {
  if (!el || !isMotionEnabled() || typeof el.animate !== 'function') {
    onComplete();
    return;
  }
  folderAnimations.get(el)?.cancel();
  const startHeight = el.scrollHeight;
  if (startHeight <= 0 || startHeight > MAX_HEIGHT_ANIM_PX) {
    onComplete();
    return;
  }

  const duration = opts?.durationMs ?? 170;
  el.style.overflow = 'hidden';
  el.style.willChange = 'height, opacity';
  try {
    const anim = el.animate(
      {
        height: [`${startHeight}px`, '0px'],
        opacity: [1, 0],
      },
      { duration, easing: ENTER_EASING },
    );
    folderAnimations.set(el, anim);
    let finished = false;
    const cleanup = () => {
      el.style.overflow = '';
      el.style.willChange = '';
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      if (folderAnimations.get(el) === anim) {
        folderAnimations.delete(el);
      }
      cleanup();
      onComplete();
    };
    anim.onfinish = finish;
    anim.oncancel = () => {
      if (folderAnimations.get(el) === anim) {
        folderAnimations.delete(el);
      }
      cleanup();
    };
  } catch {
    el.style.overflow = '';
    el.style.willChange = '';
    onComplete();
  }
}

/**
 * A floating bar closes into a smaller button at its right edge: a copy of the bar shrinks, then the button shows.
 * The copy is made by `capture` before the bar hides, so no state stays behind. Without a visible target it only fades.
 */
export function captureBar(bar: HTMLElement): (target: HTMLElement | null) => void {
  if (!isMotionEnabled() || bar.hidden || typeof bar.animate !== 'function') return () => {};
  const from = bar.getBoundingClientRect();
  const ghost = bar.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    maxWidth: 'none',
    margin: '0',
  });
  return (target) => {
    bar.parentElement?.appendChild(ghost);
    const to = target && !target.hidden ? target.getBoundingClientRect() : null;
    if (!to?.width) {
      fadeOut(ghost, () => ghost.remove());
      return;
    }
    const timing = { duration: 200, easing: ENTER_EASING };
    const radius = 'round var(--radius-lg)';
    const move = ghost.animate(
      [
        { transform: 'none', clipPath: `inset(-24px ${radius})`, opacity: 1 },
        { opacity: 0.8, offset: 0.6 },
        {
          transform: `translate(${to.right - from.right}px, ${to.bottom - from.bottom}px)`,
          clipPath: `inset(${from.height - to.height}px 0 0 ${from.width - to.width}px ${radius})`,
          opacity: 0,
        },
      ],
      timing,
    );
    move.onfinish = () => ghost.remove();
    target!.animate({ opacity: [0, 0, 1] }, timing);
  };
}
