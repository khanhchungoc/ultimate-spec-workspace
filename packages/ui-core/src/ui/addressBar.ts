/**
 * The address bar: Home, the open file's path as items, copy and bookmark. A press anywhere else
 * on it opens the folder columns with their search box.
 */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { iconSvg } from './icons.ts';
import { createPathCrumbs, type PathMenuHandler } from './pathCrumbs.ts';

export interface AddressBarHost {
  /** The first item of the path. */
  rootName(): string;
  /** A press on the bar outside its items. */
  onOpenSearch(): void;
  /** A folder item of the path was pressed ('' = the workspace). */
  onOpenFolder?(relPath: string): void;
  onPathMenu?: PathMenuHandler;
  onToggleBookmark(): void;
  onCopyPath?(path: string): void;
  onGoHome?(): void;
}

export interface AddressBarController {
  readonly el: HTMLElement;
  setPath(displayPath: string, fullPath?: string): void;
  setBookmarked(bookmarked: boolean, visible: boolean): void;
  destroy(): void;
}

/**
 * Compute the navbar's idle relative path and click/focus full OS path.
 * Handles both workspace-relative paths and absolute Windows/POSIX paths (including case-insensitive Windows drive letters).
 */
export function formatNavbarPaths(
  activePath: string,
  workspaceRoot: string,
  workspaceRoots?: ReadonlyArray<{ prefix: string; rootPath: string }>
): { displayPath: string; fullPath: string } {
  if (!activePath) return { displayPath: '', fullPath: '' };
  const normPath = activePath.replace(/\\/g, '/').replace(/\/+/g, '/');
  const normRoot = workspaceRoot.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
  const isAbsPath = /^([a-zA-Z]:\/|\/)/.test(normPath);

  if (!isAbsPath) {
    const cleanRel = normPath.replace(/^\//, '');
    if (workspaceRoots?.length) {
      const slash = cleanRel.indexOf('/');
      const first = slash === -1 ? cleanRel : cleanRel.slice(0, slash);
      const matched = workspaceRoots.find((r) => r.prefix && r.prefix === first);
      if (matched) {
        const matchedRoot = matched.rootPath.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
        const rest = slash === -1 ? '' : cleanRel.slice(slash + 1);
        return { displayPath: normPath, fullPath: rest ? `${matchedRoot}/${rest}` : matchedRoot };
      }
    }
    const fullPath = normRoot ? `${normRoot}/${cleanRel}` : activePath;
    return { displayPath: normPath, fullPath };
  }

  if (!normRoot) {
    return { displayPath: normPath, fullPath: normPath };
  }

  const isWin = /^[a-zA-Z]:\//.test(normPath) && /^[a-zA-Z]:\//.test(normRoot);
  const cmpPath = isWin ? normPath.toLowerCase() : normPath;
  const cmpRoot = isWin ? normRoot.toLowerCase() : normRoot;

  if (cmpPath === cmpRoot) {
    return { displayPath: '', fullPath: normPath };
  }
  if (cmpPath.startsWith(`${cmpRoot}/`)) {
    return { displayPath: normPath.slice(normRoot.length + 1), fullPath: normPath };
  }

  // Same Windows drive or both POSIX: build relative path with `..` segments.
  const sameRoot = isWin
    ? normPath[0].toLowerCase() === normRoot[0].toLowerCase()
    : normPath.startsWith('/') && normRoot.startsWith('/');
  if (sameRoot) {
    const pathParts = normPath.split('/');
    const rootParts = normRoot.split('/');
    let common = 0;
    while (
      common < pathParts.length &&
      common < rootParts.length &&
      (isWin ? pathParts[common].toLowerCase() === rootParts[common].toLowerCase() : pathParts[common] === rootParts[common])
    ) {
      common++;
    }
    if (common > 0) {
      const ups = rootParts.length - common;
      const rel = [...Array(ups).fill('..'), ...pathParts.slice(common)].join('/');
      if (rel) return { displayPath: rel, fullPath: normPath };
    }
  }

  return { displayPath: normPath, fullPath: normPath };
}

function homeSvg(): string {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="sb-icon"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>`;
}

export function createAddressBar(doc: Document, host: AddressBarHost): AddressBarController {
  const el = doc.createElement('div');
  el.className = 'sb-addr-bar';

  const homeHtml = host.onGoHome
    ? `<button type="button" class="sb-addr-home" title="Home" aria-label="Home">${homeSvg()}</button>`
    : '';

  el.innerHTML =
    `${homeHtml}` +
    `<div class="sb-addr-field">` +
    `<span class="sb-addr-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
    `<div class="sb-addr-crumbs" hidden><div class="sb-crumb-row"></div><span class="sb-crumb-space" aria-hidden="true"><span class="sb-crumb-hint"></span></span><span class="sb-crumb-probe" aria-hidden="true">Search or paste a path</span></div>` +
    `<button type="button" class="sb-addr-open" aria-haspopup="dialog" aria-expanded="false" aria-label="Search and browse files (Ctrl+L)"><span class="sb-truncate"></span></button>` +
    `<span class="sb-addr-hint-slot">` +
    `<kbd class="sb-addr-shortcut" aria-hidden="true">Ctrl+L</kbd>` +
    `<button type="button" class="sb-addr-copy sb-icon-btn is-lg" aria-label="Copy address" title="Copy address" hidden>${iconSvg('copy', 14)}</button>` +
    `</span>` +
    `<button type="button" class="sb-addr-bookmark sb-icon-btn" aria-pressed="false" title="Bookmark this page" aria-label="Bookmark this page" hidden>${iconSvg('bookmark', 16)}</button>` +
    `</div>`;

  const homeBtn = el.querySelector('.sb-addr-home') as HTMLButtonElement | null;
  const fieldEl = el.querySelector('.sb-addr-field') as HTMLElement;
  const openBtn = el.querySelector('.sb-addr-open') as HTMLButtonElement;
  const openText = openBtn.querySelector?.('span') as HTMLElement | null;
  const copyBtn = el.querySelector('.sb-addr-copy') as HTMLButtonElement | null;
  const bookmarkBtn = el.querySelector('.sb-addr-bookmark') as HTMLButtonElement;

  const crumbs = createPathCrumbs(fieldEl, (relPath) => host.onOpenFolder?.(relPath), host.onPathMenu, () => host.rootName());

  let currentPath = '';
  let currentFullPath = '';
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  if (openText) openText.textContent = 'Search or paste a path';
  openBtn.addEventListener('click', () => host.onOpenSearch());
  // The search icon and the gaps are the field itself: a press there opens the search too.
  fieldEl.addEventListener('click', (e) => {
    if (e.target === fieldEl || (e.target as HTMLElement).closest?.('.sb-addr-icon')) host.onOpenSearch();
  });
  homeBtn?.addEventListener('click', () => host.onGoHome?.());
  bookmarkBtn.addEventListener('click', () => host.onToggleBookmark());
  if (copyBtn) {
    copyBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const toCopy = currentPath;
      if (!toCopy) return;
      if (host.onCopyPath) {
        host.onCopyPath(toCopy);
      } else {
        void doc.defaultView?.navigator?.clipboard?.writeText?.(toCopy).catch(() => {});
      }
      if (copyResetTimer !== null) clearTimeout(copyResetTimer);
      copyBtn.setAttribute('data-copied', 'true');
      copyBtn.title = 'Copied';
      copyBtn.innerHTML = iconSvg('check', 14);
      copyResetTimer = setTimeout(() => {
        copyResetTimer = null;
        if (!copyBtn.isConnected) return;
        copyBtn.removeAttribute('data-copied');
        copyBtn.title = 'Copy address';
        copyBtn.innerHTML = iconSvg('copy', 14);
      }, 1500);
    });
  }


  return {
    el,
    setPath(path, fullPath) {
      currentPath = path;
      currentFullPath = fullPath ?? path;
      openBtn.title = currentFullPath;
      if (openText) openText.textContent = path || 'Search or paste a path';
      if (copyBtn) copyBtn.hidden = !path;
      crumbs.setPath(path);
    },
    setBookmarked(bookmarked, visible) {
      bookmarkBtn.hidden = !visible;
      bookmarkBtn.classList.toggle('is-bookmarked', bookmarked);
      bookmarkBtn.setAttribute('aria-pressed', String(bookmarked));
      const label = bookmarked ? 'Remove bookmark' : 'Bookmark this page';
      bookmarkBtn.title = label;
      bookmarkBtn.setAttribute('aria-label', label);
    },
    destroy() {
      if (copyResetTimer !== null) clearTimeout(copyResetTimer);
      copyResetTimer = null;
      crumbs.destroy();
    },
  };
}
