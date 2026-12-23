import { escapeHtml } from '../../markdown/escapeHtml.ts';
import { LruCache } from '../../ui/lruCache.ts';
import {
  mmdDetectType,
  type MermaidDetectResult,
  type UltimateDiagramKind,
} from './mermaidFlow.js';

export type { UltimateDiagramKind, MermaidDetectResult };

interface UltimateTypeModule {
  TEMPLATE: string;
  DATA_NOTE: string;
  DEFAULT_TITLE: string;
  createMermaidIO: () => {
    fromMermaid: (text: string) => {
      data: Record<string, unknown>;
      infos?: string[];
      warnings?: string[];
    };
    toMermaid: (data: Record<string, unknown>, opts?: Record<string, unknown>) => string;
  };
  createEngine: (tokens: Record<string, unknown>) => {
    layoutDiagram: (data: Record<string, unknown>) => Record<string, unknown>;
    routeDiagram: ((data: Record<string, unknown>) => Record<string, unknown>) | null;
  };
}

interface CachedRuntime {
  template: string;
  dataNote: string;
  defaultTitle: string;
  fromMermaid: ReturnType<UltimateTypeModule['createMermaidIO']>['fromMermaid'];
  layoutDiagram: (data: Record<string, unknown>) => Record<string, unknown>;
}

interface CachedLayout {
  dataJson: string;
  defaultDataTitle: string;
  infos: string[];
  warnings: string[];
}

const runtimeCache = new Map<UltimateDiagramKind, CachedRuntime>();
const layoutCache = new LruCache<string, CachedLayout>(20);
let tokensCache: Record<string, unknown> | null = null;

export function clearUltimateLayoutCache(): void {
  layoutCache.clear();
}

async function loadTokens(): Promise<Record<string, unknown>> {
  if (tokensCache) return tokensCache;
  // Node requires JSON import attributes; Vite serves JSON as a JavaScript module.
  const tokenPath = './tokens.json';
  const mod = import.meta.url.startsWith('file:')
    ? await import(/* @vite-ignore */ new URL(tokenPath, import.meta.url).href, { with: { type: 'json' } })
    : await import('./tokens.json');
  tokensCache = mod.default as Record<string, unknown>;
  return tokensCache;
}

async function importTypeModule(kind: UltimateDiagramKind): Promise<UltimateTypeModule> {
  switch (kind) {
    case 'flowchart':
      return (await import('./types/flowchart.js')) as UltimateTypeModule;
    case 'usecase':
      return (await import('./types/usecase.js')) as UltimateTypeModule;
    case 'sequence':
      return (await import('./types/sequence.js')) as UltimateTypeModule;
    case 'erd':
      return (await import('./types/erd.js')) as UltimateTypeModule;
    case 'c4':
      return (await import('./types/c4.js')) as UltimateTypeModule;
    case 'gantt':
      return (await import('./types/gantt.js')) as UltimateTypeModule;
    case 'state':
      return (await import('./types/state.js')) as UltimateTypeModule;
  }
}

async function getRuntime(kind: UltimateDiagramKind): Promise<CachedRuntime> {
  const cached = runtimeCache.get(kind);
  if (cached) return cached;
  const [mod, tokens] = await Promise.all([importTypeModule(kind), loadTokens()]);
  const io = mod.createMermaidIO();
  const engine = mod.createEngine(tokens);
  const runtime: CachedRuntime = {
    template: mod.TEMPLATE,
    dataNote: mod.DATA_NOTE,
    defaultTitle: mod.DEFAULT_TITLE,
    fromMermaid: io.fromMermaid,
    layoutDiagram: engine.layoutDiagram,
  };
  runtimeCache.set(kind, runtime);
  return runtime;
}

/** Pre-warms a diagram runtime module and design tokens during idle time. */
export async function preloadUltimateDiagramRuntime(kind: UltimateDiagramKind): Promise<void> {
  try {
    await getRuntime(kind);
  } catch {
    /* best-effort idle warmup */
  }
}

export function detectUltimateDiagram(text: string): MermaidDetectResult {
  return mmdDetectType(text);
}

export async function buildUltimateDiagramHtml(
  kind: UltimateDiagramKind,
  mermaidText: string,
  options: { title?: string; theme?: 'light' | 'dark' } = {}
): Promise<{ html: string; title: string; infos: string[]; warnings: string[] }> {
  const runtime = await getRuntime(kind);
  const cacheKey = `${kind}\0${mermaidText}`;
  let cachedLayout = layoutCache.get(cacheKey);
  if (!cachedLayout) {
    const parsed = runtime.fromMermaid(mermaidText);
    const data = { ...(parsed.data ?? {}) };
    runtime.layoutDiagram(data);
    const payload = {
      _readme: runtime.dataNote,
      ...data,
    };
    cachedLayout = {
      dataJson: JSON.stringify(payload, null, 2).replace(/<\//g, '<\\/'),
      defaultDataTitle: typeof data.title === 'string' ? data.title : '',
      infos: parsed.infos ?? [],
      warnings: parsed.warnings ?? [],
    };
    if (cachedLayout.dataJson.length <= 256 * 1024) {
      layoutCache.set(cacheKey, cachedLayout);
    }
  }

  let dataJson = cachedLayout.dataJson;
  const shouldOverrideTitle =
    Boolean(options.title) &&
    (!cachedLayout.defaultDataTitle || cachedLayout.defaultDataTitle === runtime.defaultTitle);
  const resolvedTitle = String(
    (shouldOverrideTitle ? options.title : cachedLayout.defaultDataTitle) ||
      options.title ||
      runtime.defaultTitle
  );
  if (shouldOverrideTitle && options.title !== cachedLayout.defaultDataTitle) {
    const parsedPayload = JSON.parse(dataJson.replace(/<\\\//g, '</')) as Record<string, unknown>;
    parsedPayload.title = options.title;
    dataJson = JSON.stringify(parsedPayload, null, 2).replace(/<\//g, '<\\/');
  }

  const escapedTitle = escapeHtml(resolvedTitle);
  const theme = options.theme === 'dark' ? 'dark' : 'light';

  const html = runtime.template
    .replace(/__SB_TITLE__/g, () => escapedTitle)
    .replace('__SB_DATA__', () => dataJson)
    .replace('__SB_THEME__', () => theme);

  return {
    html,
    title: resolvedTitle,
    infos: cachedLayout.infos,
    warnings: cachedLayout.warnings,
  };
}
