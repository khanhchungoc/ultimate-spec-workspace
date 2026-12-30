import type { UltimateDiagramKind } from './ultimateDiagram/renderer.ts';

export type MermaidCreatorKind = Exclude<UltimateDiagramKind, 'bpmn'>;
export type DiagramCreatorChoice = MermaidCreatorKind | 'other-mermaid';
export type DiagramPickerChoice = DiagramCreatorChoice;

export interface DiagramTypeOption {
  id: MermaidCreatorKind;
  title: string;
  description: string;
}

export interface DiagramMenuChoice {
  choice: DiagramCreatorChoice;
  label: string;
  description: string;
  keywords: string[];
}

export const DIAGRAM_TYPE_OPTIONS: readonly DiagramTypeOption[] = [
  {
    id: 'flowchart',
    title: 'Flowchart',
    description: 'Process steps, decisions, and branches',
  },
  {
    id: 'sequence',
    title: 'Sequence',
    description: 'Interactions between actors or services over time',
  },
  {
    id: 'erd',
    title: 'ERD',
    description: 'Database tables, fields, and relationships',
  },
  {
    id: 'c4',
    title: 'C4',
    description: 'System context, containers, and components',
  },
  {
    id: 'state',
    title: 'State',
    description: 'States and transitions of an entity',
  },
  {
    id: 'usecase',
    title: 'Use Case',
    description: 'Actors and user goals',
  },
  {
    id: 'gantt',
    title: 'Gantt',
    description: 'Project phases, tasks, and timelines',
  },
];

export const OTHER_MERMAID_OPTION = {
  id: 'other-mermaid' as const,
  title: 'Other Mermaid (code)',
  description: 'Mindmap, pie, class, or custom Mermaid syntax',
};

const DIAGRAM_CHOICE_KEYWORDS: Record<DiagramCreatorChoice, string[]> = {
  flowchart: ['diagram', 'mermaid', 'flowchart', 'flow', 'process'],
  sequence: ['diagram', 'mermaid', 'sequence', 'interaction', 'actor'],
  erd: ['diagram', 'mermaid', 'erd', 'entity', 'database', 'table'],
  c4: ['diagram', 'mermaid', 'c4', 'context', 'container', 'component'],
  state: ['diagram', 'mermaid', 'state', 'transition'],
  usecase: ['diagram', 'mermaid', 'usecase', 'use case', 'actor'],
  gantt: ['diagram', 'mermaid', 'gantt', 'timeline', 'roadmap', 'schedule'],
  'other-mermaid': ['diagram', 'mermaid', 'mindmap', 'pie', 'class', 'classdiagram', 'timeline', 'journey', 'kanban', 'code'],
};

export const DIAGRAM_MENU_CHOICES: readonly DiagramMenuChoice[] = [
  ...DIAGRAM_TYPE_OPTIONS.map((opt) => ({
    choice: opt.id,
    label: opt.title,
    description: opt.description,
    keywords: DIAGRAM_CHOICE_KEYWORDS[opt.id],
  })),
  {
    choice: OTHER_MERMAID_OPTION.id,
    label: OTHER_MERMAID_OPTION.title,
    description: OTHER_MERMAID_OPTION.description,
    keywords: DIAGRAM_CHOICE_KEYWORDS['other-mermaid'],
  },
];

export function filterDiagramMenuChoices(query: string): DiagramMenuChoice[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...DIAGRAM_MENU_CHOICES];
  return DIAGRAM_MENU_CHOICES.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(q))
  );
}

const STARTER_CODE: Record<DiagramCreatorChoice, string> = {
  flowchart: ['flowchart LR', '  A[Start] --> B[End]'].join('\n'),
  sequence: [
    'sequenceDiagram',
    '  participant User',
    '  participant Service',
    '  User->>Service: Request',
    '  Service-->>User: Response',
  ].join('\n'),
  erd: [
    'erDiagram',
    '  USER ||--o{ ORDER : places',
    '  USER {',
    '    string id PK',
    '    string name',
    '  }',
    '  ORDER {',
    '    string id PK',
    '    string user_id FK',
    '  }',
  ].join('\n'),
  c4: [
    'C4Context',
    '  Person(user, "User", "Uses the system")',
    '  System(app, "Application", "Handles requests")',
    '  Rel(user, app, "Uses")',
  ].join('\n'),
  state: [
    'stateDiagram-v2',
    '  [*] --> Draft',
    '  Draft --> Active : Publish',
    '  Active --> [*]',
  ].join('\n'),
  usecase: [
    '%% @type usecase',
    'flowchart LR',
    '  User[User]',
    '  subgraph System',
    '    UC1((Use Case))',
    '  end',
    '  User --> UC1',
  ].join('\n'),
  gantt: [
    'gantt',
    '  title Project Timeline',
    '  section Phase 1',
    '    Planning :p1, 2026-01-01, 5d',
    '    Build :p2, after p1, 7d',
  ].join('\n'),
  'other-mermaid': ['mindmap', '  root((Topic))', '    Idea 1', '    Idea 2'].join('\n'),
};

export function getDiagramStarterCode(choice: DiagramCreatorChoice): string {
  return STARTER_CODE[choice];
}

export function buildDiagramFenceMarkdown(choice: DiagramCreatorChoice): string {
  return `\`\`\`mermaid\n${getDiagramStarterCode(choice)}\n\`\`\``;
}

export function insertDiagramFenceAtLine(
  markdownText: string,
  afterLine: number,
  choice: DiagramCreatorChoice
): { text: string; startLine: number; endLine: number; code: string } {
  const eol = markdownText.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdownText.split(/\r?\n/);
  const idx = Math.min(lines.length, Math.max(0, afterLine));
  const code = getDiagramStarterCode(choice);
  const snippetLines = `\`\`\`mermaid\n${code}\n\`\`\``.split('\n');
  const prefix = idx > 0 && lines[idx - 1].trim() !== '' ? [''] : [];
  const suffix = idx < lines.length && lines[idx].trim() !== '' ? [''] : [];
  const next = [...lines.slice(0, idx), ...prefix, ...snippetLines, ...suffix, ...lines.slice(idx)];
  const startLine = idx + prefix.length + 1;
  const endLine = startLine + snippetLines.length - 1;
  return {
    text: next.join(eol),
    startLine,
    endLine,
    code,
  };
}
