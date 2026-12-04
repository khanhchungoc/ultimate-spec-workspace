import { escapeHtml } from '../../markdown/renderer.ts';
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

const runtimeCache = new Map<UltimateDiagramKind, CachedRuntime>();
let tokensCache: Record<string, unknown> | null = null;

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

export function detectUltimateDiagram(text: string): MermaidDetectResult {
  return mmdDetectType(text);
}

export async function buildUltimateDiagramHtml(
  kind: UltimateDiagramKind,
  mermaidText: string,
  options: { title?: string; theme?: 'light' | 'dark' } = {}
): Promise<{ html: string; title: string; infos: string[]; warnings: string[] }> {
  const runtime = await getRuntime(kind);
  const parsed = runtime.fromMermaid(mermaidText);
  const data = { ...(parsed.data ?? {}) };

  if (options.title && (!data.title || data.title === runtime.defaultTitle)) {
    data.title = options.title;
  }

  runtime.layoutDiagram(data);

  const payload = {
    _readme: runtime.dataNote,
    ...data,
  };
  const jsonText = JSON.stringify(payload, null, 2).replace(/<\//g, '<\\/');
  const resolvedTitle = String(data.title || options.title || runtime.defaultTitle);
  const escapedTitle = escapeHtml(resolvedTitle);
  const theme = options.theme === 'dark' ? 'dark' : 'light';

  const html = runtime.template
    .replace(/__SB_TITLE__/g, () => escapedTitle)
    .replace('__SB_DATA__', () => jsonText)
    .replace('__SB_THEME__', () => theme);

  return {
    html,
    title: resolvedTitle,
    infos: parsed.infos ?? [],
    warnings: parsed.warnings ?? [],
  };
}
