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
