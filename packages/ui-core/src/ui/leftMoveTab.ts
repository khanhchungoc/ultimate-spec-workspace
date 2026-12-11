import { iconSvg } from './icons.ts';

export interface DragReorderPlan {
  candidates: HTMLElement[];
  sourceElements: HTMLElement[];
  isValidSlot: (slotIdx: number) => boolean;
  onDropSlot: (slotIdx: number) => void;
}

export interface LeftMoveTabOptions {
  tabEl: HTMLButtonElement;
  rootEl: HTMLElement;
  canMoveUp: () => boolean;
  canMoveDown: () => boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  getDragPlan: () => DragReorderPlan | null;
  onMenuOpenChange?: (open: boolean) => void;
  onClickMenu?: (tabEl: HTMLButtonElement) => void;
}

let activeMenuCleanup: (() => void) | null = null;

export function closeActiveMoveMenu(): void {
  activeMenuCleanup?.();
  activeMenuCleanup = null;
}

export function createLeftTabButton(label: string, extraClass = ''): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = extraClass ? `sb-left-tab ${extraClass}` : 'sb-left-tab';
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.title = `${label} — Drag to move, click for actions`;
  btn.innerHTML = `<span class="sb-left-tab-grip" aria-hidden="true">${iconSvg('grip', 16)}</span>`;
  return btn;
}

function openMoveMenu(
  tabEl: HTMLButtonElement,
  rootEl: HTMLElement,
  canUp: boolean,
  canDown: boolean,
  onMoveUp: () => void,
  onMoveDown: () => void,
  onOpenChange?: (open: boolean) => void
): void {
  closeActiveMoveMenu();

  const menu = document.createElement('div');
  menu.className = 'sb-move-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', tabEl.getAttribute('aria-label') || 'Move item');

  const upBtn = document.createElement('button');
  upBtn.type = 'button';
  upBtn.className = 'sb-move-menu-item';
  upBtn.setAttribute('role', 'menuitem');
  upBtn.innerHTML = `${iconSvg('arrow-up', 14)}<span>Move up</span>`;
  upBtn.disabled = !canUp;

  const downBtn = document.createElement('button');
  downBtn.type = 'button';
  downBtn.className = 'sb-move-menu-item';
  downBtn.setAttribute('role', 'menuitem');
  downBtn.innerHTML = `${iconSvg('arrow-down', 14)}<span>Move down</span>`;
  downBtn.disabled = !canDown;

  menu.append(upBtn, downBtn);
  rootEl.appendChild(menu);

  const tabRect = tabEl.getBoundingClientRect();
  const menuW = menu.offsetWidth || 136;
  const menuH = menu.offsetHeight || 68;
  const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, tabRect.right + 6));
  const top = Math.max(8, Math.min(window.innerHeight - menuH - 8, tabRect.top));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  tabEl.setAttribute('aria-expanded', 'true');
  onOpenChange?.(true);

  const cleanup = (restoreFocus = false, notify = true) => {
    document.removeEventListener('mousedown', onDocMouseDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    menu.remove();
    tabEl.setAttribute('aria-expanded', 'false');
    if (notify) onOpenChange?.(false);
    if (activeMenuCleanup === cleanupFn) {
      activeMenuCleanup = null;
    }
    if (restoreFocus && tabEl.isConnected) {
      tabEl.focus();
    }
  };
  const cleanupFn = () => cleanup(false, true);
  activeMenuCleanup = cleanupFn;

  const onDocMouseDown = (ev: MouseEvent) => {
    const target = ev.target as Node | null;
    if (target && (menu.contains(target) || tabEl.contains(target))) return;
    cleanup(false, true);
  };

  const onDocKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      cleanup(true, true);
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const items = [upBtn, downBtn].filter((b) => !b.disabled);
      if (items.length === 0) return;
      ev.preventDefault();
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      const nextIdx =
        ev.key === 'ArrowDown'
          ? (idx + 1) % items.length
          : (idx - 1 + items.length) % items.length;
      items[nextIdx].focus();
    }
  };

  upBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    cleanup(false, false);
    onMoveUp();
    onOpenChange?.(false);
  });
  downBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    cleanup(false, false);
    onMoveDown();
    onOpenChange?.(false);
  });

  document.addEventListener('mousedown', onDocMouseDown, true);
  document.addEventListener('keydown', onDocKeyDown, true);

  const firstEnabled = !upBtn.disabled ? upBtn : !downBtn.disabled ? downBtn : null;
  firstEnabled?.focus();
}

export function attachLeftTabInteraction(options: LeftMoveTabOptions): () => void {
  const {
    tabEl,
    rootEl,
    canMoveUp,
    canMoveDown,
    onMoveUp,
    onMoveDown,
    getDragPlan,
    onMenuOpenChange,
    onClickMenu,
  } = options;

  const triggerMenu = () => {
    if (onClickMenu) {
      onClickMenu(tabEl);
    } else {
      openMoveMenu(tabEl, rootEl, canMoveUp(), canMoveDown(), onMoveUp, onMoveDown, onMenuOpenChange);
    }
  };

  let suppressNextClick = false;
  let activeDragCleanup: (() => void) | null = null;

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;

    e.preventDefault();
    e.stopPropagation();
    closeActiveMoveMenu();

    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    let isDragging = false;
    let plan: DragReorderPlan | null = null;
    let activeSlotIdx: number | null = null;
    let indicatorEl: HTMLElement | null = null;

    const clearIndicator = () => {
      indicatorEl?.remove();
      indicatorEl = null;
    };

    const ensureIndicator = (): HTMLElement => {
      if (!indicatorEl) {
        indicatorEl = document.createElement('div');
        indicatorEl.className = 'sb-drop-indicator';
        rootEl.appendChild(indicatorEl);
      }
      return indicatorEl;
    };

    const updateDropSlot = (clientY: number) => {
      if (!plan) return;
      const rects = plan.candidates.map((el) => el.getBoundingClientRect());
      let slotIdx = rects.length;
      for (let i = 0; i < rects.length; i++) {
        const midY = rects[i].top + rects[i].height / 2;
        if (clientY < midY) {
          slotIdx = i;
          break;
        }
      }

      if (!plan.isValidSlot(slotIdx)) {
        activeSlotIdx = null;
        clearIndicator();
        return;
      }

      activeSlotIdx = slotIdx;
      const line = ensureIndicator();
      const refRect = slotIdx < rects.length ? rects[slotIdx] : rects[rects.length - 1];
      const y = slotIdx < rects.length ? refRect.top - 1 : refRect.bottom - 1;
      line.style.top = `${Math.max(0, y)}px`;
      line.style.left = `${refRect.left}px`;
      line.style.width = `${Math.max(40, refRect.width)}px`;
    };

    const endDrag = (commit: boolean) => {
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerCancel, true);
      document.removeEventListener('keydown', onDragKeyDown, true);
      tabEl.removeEventListener('lostpointercapture', onLostCapture);
      if (tabEl.hasPointerCapture?.(pointerId)) {
        try {
          tabEl.releasePointerCapture(pointerId);
        } catch {
          // ignore if capture already released
        }
      }
      rootEl.classList.remove('sb-grabbing');
      plan?.sourceElements.forEach((el) => el.classList.remove('sb-drag-source'));
      clearIndicator();
      activeDragCleanup = null;

      if (commit && isDragging && plan && activeSlotIdx !== null) {
        plan.onDropSlot(activeSlotIdx);
        onMenuOpenChange?.(false);
      } else if (isDragging) {
        onMenuOpenChange?.(false);
      }
    };

    const onPointerMove = (moveEv: PointerEvent) => {
      if (moveEv.pointerId !== pointerId) return;
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!isDragging && Math.hypot(dx, dy) > 4) {
        const resolvedPlan = getDragPlan();
        if (!resolvedPlan || resolvedPlan.candidates.length === 0) {
          endDrag(false);
          return;
        }
        plan = resolvedPlan;
        isDragging = true;
        suppressNextClick = true;
        onMenuOpenChange?.(true);
        rootEl.classList.add('sb-grabbing');
        plan.sourceElements.forEach((el) => el.classList.add('sb-drag-source'));
        try {
          tabEl.setPointerCapture?.(pointerId);
        } catch {
          // ignore if element is not capturable in test env
        }
      }
      if (isDragging) {
        moveEv.preventDefault();
        updateDropSlot(moveEv.clientY);
      }
    };

    const onPointerUp = (upEv: PointerEvent) => {
      if (upEv.pointerId !== pointerId) return;
      const wasDragging = isDragging;
      endDrag(wasDragging);
      if (!wasDragging) {
        triggerMenu();
        suppressNextClick = true;
      }
    };

    const onPointerCancel = (cancelEv: PointerEvent) => {
      if (cancelEv.pointerId !== pointerId) return;
      endDrag(false);
    };

    const onLostCapture = () => {
      if (isDragging) {
        endDrag(false);
      }
    };

    const onDragKeyDown = (keyEv: KeyboardEvent) => {
      if (keyEv.key === 'Escape' && isDragging) {
        keyEv.preventDefault();
        keyEv.stopPropagation();
        endDrag(false);
      }
    };

    activeDragCleanup?.();
    activeDragCleanup = () => endDrag(false);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerCancel, true);
    document.addEventListener('keydown', onDragKeyDown, true);
    tabEl.addEventListener('lostpointercapture', onLostCapture);
  };

  const onClick = (e: MouseEvent) => {
    e.stopPropagation();
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    triggerMenu();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (canMoveUp()) onMoveUp();
    } else if (e.altKey && e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (canMoveDown()) onMoveDown();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      triggerMenu();
    }
  };

  tabEl.addEventListener('pointerdown', onPointerDown);
  tabEl.addEventListener('click', onClick);
  tabEl.addEventListener('keydown', onKeyDown);

  return () => {
    activeDragCleanup?.();
    tabEl.removeEventListener('pointerdown', onPointerDown);
    tabEl.removeEventListener('click', onClick);
    tabEl.removeEventListener('keydown', onKeyDown);
  };
}
