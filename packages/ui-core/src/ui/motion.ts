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
