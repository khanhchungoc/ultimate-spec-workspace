export const TEMPLATE: string;
export const DATA_NOTE: string;
export const DEFAULT_TITLE: string;
export function createMermaidIO(): {
  fromMermaid: (text: string) => { data: Record<string, unknown>; infos?: string[]; warnings?: string[] };
  toMermaid: (data: Record<string, unknown>, opts?: Record<string, unknown>) => string;
};
export function createEngine(tokens: Record<string, unknown>): {
  layoutDiagram: (data: Record<string, unknown>) => Record<string, unknown>;
  routeDiagram: ((data: Record<string, unknown>) => Record<string, unknown>) | null;
};
