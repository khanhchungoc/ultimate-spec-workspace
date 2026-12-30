export type UltimateDiagramKind = 'flowchart' | 'usecase' | 'sequence' | 'erd' | 'c4' | 'gantt' | 'state' | 'bpmn';
export interface MermaidDetectResult {
  kind: UltimateDiagramKind | '';
  unsupported: string;
  text: string;
}
export function mmdDetectType(text: string): MermaidDetectResult;
export function mmdStripFence(text: string): string;
