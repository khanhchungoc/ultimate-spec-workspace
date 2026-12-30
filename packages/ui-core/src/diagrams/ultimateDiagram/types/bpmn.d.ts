export const TEMPLATE: string;
export const DATA_NOTE: string;
export const DEFAULT_TITLE: string;
export function createBpmnIO(): {
  readBpmn: (
    source: string | ArrayBuffer | ArrayBufferView,
    opts?: { maxBytes?: number }
  ) => { data: Record<string, unknown>; infos?: string[]; warnings?: string[] };
  BpmnError: new (message: string) => Error;
  BPMN_MAX_BYTES: number;
};
export function createEngine(tokens: Record<string, unknown>): {
  layoutDiagram: (data: Record<string, unknown>) => Record<string, unknown>;
  routeDiagram: ((data: Record<string, unknown>) => Record<string, unknown>) | null;
};
