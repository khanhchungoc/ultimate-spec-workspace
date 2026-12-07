import {
  mountDiagramCard,
  type DiagramDescriptor,
  type DiagramMountCallbacks,
  type DiagramMountHandle,
  type PickedDiagramItem,
} from './diagramRouter.ts';

export interface LazyDiagramMountHandle extends DiagramMountHandle {
  hibernate: () => boolean;
  rebindHost: (nextHost: HTMLElement) => void;
}

export interface LazyDiagramMountOptions {
  eager?: boolean;
  rootMargin?: string;
}

function createPlaceholderCard(hostEl: HTMLElement, descriptor: DiagramDescriptor): HTMLElement {
  const doc = hostEl.ownerDocument;
  const card = doc.createElement('div');
  card.className = 'sb-diagram-card sb-diagram-lazy-placeholder';
  card.style.minHeight = '240px';

  const header = doc.createElement('div');
  header.className = 'sb-diagram-lazy-header';

  const badge = doc.createElement('span');
  badge.className = 'sb-diagram-lazy-badge';
  badge.textContent = descriptor.kind.toUpperCase();

  const title = doc.createElement('span');
  title.className = 'sb-diagram-lazy-title';
  title.textContent = descriptor.title || descriptor.path || descriptor.kind;

  header.appendChild(badge);
  header.appendChild(title);
  card.appendChild(header);

  hostEl.innerHTML = '';
  hostEl.appendChild(card);
  return card;
}

export function mountLazyDiagramCard(
  hostEl: HTMLElement,
  descriptor: DiagramDescriptor,
  content: string | undefined,
  callbacks?: DiagramMountCallbacks,
  options?: LazyDiagramMountOptions
): LazyDiagramMountHandle {
  let currentHost = hostEl;
  let latestContent = content;
  let latestCallbacks = callbacks;
  let inner: DiagramMountHandle | null = null;
  let placeholderEl: HTMLElement | null = null;
  let observer: IntersectionObserver | null = null;
  let destroyed = false;

  const disconnectObserver = (): void => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  };

  const mountInner = (): DiagramMountHandle => {
    if (inner) return inner;
    disconnectObserver();
    placeholderEl = null;
    inner = mountDiagramCard(currentHost, descriptor, latestContent, latestCallbacks);
    return inner;
  };

  const attachObserver = (): void => {
    if (destroyed || typeof IntersectionObserver === 'undefined') return;
    disconnectObserver();
    observer = new IntersectionObserver(
      (entries) => {
        if (destroyed) return;
        const isVisible = entries.some((entry) => entry.isIntersecting || entry.intersectionRatio > 0);
        if (isVisible) {
          mountInner();
        }
      },
      { rootMargin: options?.rootMargin ?? '300px 0px' }
    );
    observer.observe(currentHost);
  };

  if (options?.eager || typeof IntersectionObserver === 'undefined') {
    mountInner();
  } else {
    placeholderEl = createPlaceholderCard(currentHost, descriptor);
    attachObserver();
  }

  return {
    isDirty: () => inner?.isDirty() ?? false,
    isHosted: () => inner?.isHosted() ?? false,
    requestSave: async () => {
      if (destroyed) return false;
      const mounted = mountInner();
      return mounted.requestSave();
    },
    pickItemAt: async (clientX: number, clientY: number): Promise<PickedDiagramItem | null> => {
      if (destroyed) return null;
      const mounted = mountInner();
      return mounted.pickItemAt(clientX, clientY);
    },
    updateContent: (nextContent: string) => {
      latestContent = nextContent;
      inner?.updateContent(nextContent);
    },
    updateCallbacks: (nextCallbacks: DiagramMountCallbacks) => {
      latestCallbacks = nextCallbacks;
      inner?.updateCallbacks(nextCallbacks);
    },
    getCard: () => inner?.getCard() ?? placeholderEl ?? currentHost,
    getIframe: () => inner?.getIframe() ?? null,
    rebindHost: (nextHost: HTMLElement) => {
      if (destroyed || currentHost === nextHost) return;
      currentHost = nextHost;
      if (!inner) attachObserver();
    },
    hibernate: () => {
      if (destroyed || !inner || inner.isDirty()) {
        return false;
      }
      inner.destroy();
      inner = null;
      placeholderEl = createPlaceholderCard(currentHost, descriptor);
      attachObserver();
      return true;
    },
    destroy: () => {
      destroyed = true;
      disconnectObserver();
      if (inner) {
        inner.destroy();
        inner = null;
      }
      placeholderEl = null;
    },
  };
}
