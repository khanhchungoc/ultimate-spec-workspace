const SPRING_PULSE_EASING =
  'linear(0, 0.1021, 0.3124, 0.5352, 0.7235, 0.8616, 0.9511, 1.0018, 1.0252, 1.0315, 1.0288, 1.0223, 1.0152, 1.0092, 1)';
const ENTER_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function isMotionEnabled(): boolean {
  try {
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

export function animateEnter(
  el: Element | null | undefined,
  opts?: { y?: number; durationMs?: number },
): void {
  if (!el || !isMotionEnabled() || typeof el.animate !== 'function') {
    return;
  }

  const y = opts?.y ?? 4;
  const duration = opts?.durationMs ?? 140;

  try {
    el.animate(
      {
        opacity: [0, 1],
        transform: [`translateY(${y}px) scale(0.98)`, 'translateY(0) scale(1)'],
      },
      { duration, easing: ENTER_EASING },
    );
  } catch {
    // Ignore WAAPI errors in unsupported or detached environments
  }
}

const scrollLeftAnimations = new WeakMap<HTMLElement, number>();
const folderAnimations = new WeakMap<HTMLElement, Animation>();

export function animateScrollLeft(
  el: HTMLElement | null | undefined,
  targetScrollLeft: number,
  opts?: { durationMs?: number },
): void {
  if (!el) return;
  const clampedTarget = Math.max(0, Math.round(targetScrollLeft));
  const prevRaf = scrollLeftAnimations.get(el);
  if (prevRaf !== undefined && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(prevRaf);
    scrollLeftAnimations.delete(el);
  }

  const start = el.scrollLeft;
  if (
    Math.abs(clampedTarget - start) < 1 ||
    !isMotionEnabled() ||
    typeof requestAnimationFrame !== 'function'
  ) {
    el.scrollLeft = clampedTarget;
    return;
  }

  const duration = opts?.durationMs ?? 220;
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const step = (now: number) => {
    const elapsed = Math.max(0, now - startTime);
    const progress = Math.min(1, elapsed / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.scrollLeft = start + (clampedTarget - start) * eased;
    if (progress < 1) {
      scrollLeftAnimations.set(el, requestAnimationFrame(step));
    } else {
      el.scrollLeft = clampedTarget;
      scrollLeftAnimations.delete(el);
    }
  };

  scrollLeftAnimations.set(el, requestAnimationFrame(step));
}

export function animateFolderExpand(
  el: HTMLElement | null | undefined,
  opts?: { durationMs?: number },
): void {
  if (!el || !isMotionEnabled() || typeof el.animate !== 'function') {
    return;
  }
  folderAnimations.get(el)?.cancel();
  const targetHeight = el.scrollHeight;
  if (targetHeight <= 0) return;

  const duration = opts?.durationMs ?? 190;
  el.style.overflow = 'hidden';
  try {
    const anim = el.animate(
      {
        height: ['0px', `${targetHeight}px`],
        opacity: [0, 1],
      },
      { duration, easing: ENTER_EASING },
    );
    folderAnimations.set(el, anim);
    const cleanup = () => {
      if (folderAnimations.get(el) === anim) {
        folderAnimations.delete(el);
      }
      el.style.overflow = '';
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  } catch {
    el.style.overflow = '';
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
  if (startHeight <= 0) {
    onComplete();
    return;
  }

  const duration = opts?.durationMs ?? 170;
  el.style.overflow = 'hidden';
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
    const finish = () => {
      if (finished) return;
      finished = true;
      if (folderAnimations.get(el) === anim) {
        folderAnimations.delete(el);
      }
      el.style.overflow = '';
      onComplete();
    };
    anim.onfinish = finish;
    anim.oncancel = () => {
      if (folderAnimations.get(el) === anim) {
        folderAnimations.delete(el);
      }
      el.style.overflow = '';
    };
  } catch {
    el.style.overflow = '';
    onComplete();
  }
}
