import { ALL_SPECS, BOARD_VIEW_PATH } from '../specView.ts';
import type { AppSession } from './appSession.ts';
import { iconSvg } from './icons.ts';
import type { SpecBoard } from './specBoardView.ts';

export interface HomeNavState {
  icon: 'blocks' | 'home';
  label: 'All specs' | 'Home';
  pressed: boolean;
}

export interface HomeNavButtonDeps {
  openHome(): void;
  getNavToken(): number;
}

export function resolveHomeNavState(hasSpecs: boolean, activePath: string, boardScope: string): HomeNavState {
  if (hasSpecs) {
    return {
      icon: 'blocks',
      label: 'All specs',
      pressed: activePath === BOARD_VIEW_PATH && boardScope === ALL_SPECS,
    };
  }
  return {
    icon: 'home',
    label: 'Home',
    pressed: !activePath,
  };
}

export function createHomeNavButton(
  btnEl: HTMLButtonElement,
  session: Pick<AppSession, 'activePath'>,
  board: Pick<SpecBoard, 'source' | 'model' | 'scope' | 'open' | 'ensureLoaded'>,
  deps: HomeNavButtonDeps
) {
  let currentIcon: 'blocks' | 'home' | null = btnEl.firstElementChild ? 'home' : null;
  let pending = false;

  const hasSpecs = () => (board.model()?.items.size ?? 0) > 0;

  function sync(): void {
    const state = resolveHomeNavState(hasSpecs(), session.activePath, board.scope());
    if (currentIcon !== state.icon) {
      currentIcon = state.icon;
      btnEl.innerHTML = iconSvg(state.icon, 16);
    }
    if (btnEl.title !== state.label) btnEl.title = state.label;
    if (btnEl.getAttribute('aria-label') !== state.label) btnEl.setAttribute('aria-label', state.label);
    const pressed = String(state.pressed);
    if (btnEl.getAttribute('aria-pressed') !== pressed) btnEl.setAttribute('aria-pressed', pressed);
  }

  async function onClick(): Promise<void> {
    if (pending) return;
    const startPath = session.activePath;
    const startScope = board.scope();
    const startToken = deps.getNavToken();
    if (board.source && !board.model()) {
      pending = true;
      btnEl.setAttribute('aria-busy', 'true');
      try {
        await board.ensureLoaded();
      } finally {
        pending = false;
        btnEl.removeAttribute('aria-busy');
      }
      if (!btnEl.isConnected) return;
      if (session.activePath !== startPath || board.scope() !== startScope || deps.getNavToken() !== startToken) {
        sync();
        return;
      }
    }
    sync();
    if (hasSpecs()) {
      if (session.activePath === BOARD_VIEW_PATH && board.scope() === ALL_SPECS) return;
      board.open(ALL_SPECS);
    } else {
      if (!session.activePath) return;
      deps.openHome();
    }
  }

  btnEl.addEventListener('click', () => {
    void onClick();
  });

  return { sync };
}
