import type { TableData } from './parser.ts';

const ROW_HEADING_RE =
  /^(\s*)(Scenario Outline|Scenario Template|Scenario|Example|Acceptance Criteri(?:a|on)(?:[ \t]*[-#]?[ \t]*[\w.-]+)?|A\.?C\.?(?:[ \t]*[-#]?[ \t]*[\w.-]+)?)[ \t]*:[ \t]?/i;
const EXAMPLES_RE = /^(\s*)Examples[ \t]*:[ \t]?/i;
const STEP_RE = /^(\s*)(Given|When|Then|And|But|\*)(?=\s|$)[ \t]?/;
const PIPE_ROW_RE = /^\s*\|.*\|\s*$/;
const DOCSTRING_RE = /^\s*"""/;
const NESTED_LINK_RE = /\[[^\]]+\]\(#gh-table:([^)]+)\)/g;

export interface NestedGherkinTable {
  id: string;
  label: string;
  heading?: string;
  indent: string;
  table: TableData;
  rawLines: string[];
}

export interface GherkinPhaseData {
  steps: string[];
  tables: NestedGherkinTable[];
  docStrings: string[][];
}

export interface GherkinScenarioRow {
  heading: string;
  indent: string;
  stepIndent: string;
  tags: string[];
  given: GherkinPhaseData;
  when: GherkinPhaseData;
  then: GherkinPhaseData;
  examples: NestedGherkinTable[];
}

export interface ParsedGherkinTable {
  preamble: string[];
  scenarios: GherkinScenarioRow[];
  table: TableData;
  nestedById: Map<string, NestedGherkinTable>;
}

function splitPipeCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

/** Parse Gherkin pipe-table lines into `TableData` (first row as headers, remaining as data rows). */
export function parsePipeTableLines(lines: string[]): TableData {
  const parsedRows = lines.map(splitPipeCells);
  const headers = parsedRows[0] ?? ['Column 1'];
  const colCount = headers.length;
  const rows = parsedRows.slice(1).map((r) => {
    const padded = r.slice(0, colCount);
    while (padded.length < colCount) padded.push('');
    return padded;
  });
  return {
    headers,
    alignments: headers.map(() => 'left' as const),
    rows,
    freezeCols: 0,
    freezeRows: 0,
  };
}

/** Serialize `TableData` back into aligned Gherkin pipe lines. */
export function serializePipeTableLines(table: TableData, indent: string): string[] {
  const allRows = [table.headers, ...table.rows];
  const colCount = table.headers.length;
  const widths = Array.from({ length: colCount }, (_, c) =>
    Math.max(1, ...allRows.map((r) => (r[c] ?? '').replace(/<br\s*\/?>/gi, ' ').trim().length))
  );
  return allRows.map((row) => {
    const cells = Array.from({ length: colCount }, (_, c) => {
      const val = (row[c] ?? '').replace(/<br\s*\/?>/gi, ' ').trim();
      return val.padEnd(widths[c], ' ');
    });
    return `${indent}| ${cells.join(' | ')} |`;
  });
}

function emptyPhase(): GherkinPhaseData {
  return { steps: [], tables: [], docStrings: [] };
}

function phaseCellText(phase: GherkinPhaseData): string {
  const parts: string[] = [...phase.steps];
  for (const t of phase.tables) {
    parts.push(`[${t.label}](#gh-table:${t.id})`);
  }
  return parts.join('<br>');
}

function acCellText(row: GherkinScenarioRow): string {
  const parts = [row.heading];
  for (const ex of row.examples) {
    parts.push(`[${ex.label}](#gh-table:${ex.id})`);
  }
  return parts.join('<br>');
}

/** Convert a Gherkin/AC block into an editable `AC | Given | When | Then` table plus nested Spotlight tables. */
export function parseGherkinToTable(code: string): ParsedGherkinTable {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const preamble: string[] = [];
  const scenarios: GherkinScenarioRow[] = [];
  const nestedById = new Map<string, NestedGherkinTable>();

  let current: GherkinScenarioRow | null = null;
  let phase: 'given' | 'when' | 'then' | null = null;
  let inDocString = false;
  let activeDocString: string[] | null = null;
  let pendingTags: string[] = [];
  let tableSeq = 0;

  const flushPipeRun = (pipeLines: string[], indent: string, exHeading?: string) => {
    if (pipeLines.length === 0 || !current) return;
    const id = `t${tableSeq++}`;
    const table = parsePipeTableLines(pipeLines);
    const n = table.rows.length;
    const rowWord = n === 1 ? 'row' : 'rows';
    if (exHeading !== undefined) {
      const nested: NestedGherkinTable = {
        id,
        label: `Examples (${n} ${rowWord})`,
        heading: exHeading,
        indent,
        table,
        rawLines: [...pipeLines],
      };
      current.examples.push(nested);
      nestedById.set(id, nested);
    } else {
      const targetPhase = phase ?? 'given';
      const nested: NestedGherkinTable = {
        id,
        label: `Data table (${n} ${rowWord})`,
        indent,
        table,
        rawLines: [...pipeLines],
      };
      current[targetPhase].tables.push(nested);
      nestedById.set(id, nested);
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (DOCSTRING_RE.test(line)) {
      if (!inDocString) {
        inDocString = true;
        activeDocString = [line];
      } else {
        inDocString = false;
        activeDocString?.push(line);
        if (current && activeDocString) {
          current[phase ?? 'given'].docStrings.push(activeDocString);
        }
        activeDocString = null;
      }
      i++;
      continue;
    }
    if (inDocString) {
      activeDocString?.push(line);
      i++;
      continue;
    }

    const headingMatch = ROW_HEADING_RE.exec(line);
    if (headingMatch) {
      const indent = headingMatch[1] ?? '';
      current = {
        heading: line.trim(),
        indent,
        stepIndent: `${indent}  `,
        tags: pendingTags,
        given: emptyPhase(),
        when: emptyPhase(),
        then: emptyPhase(),
        examples: [],
      };
      pendingTags = [];
      phase = null;
      scenarios.push(current);
      i++;
      continue;
    }

    if (!current) {
      if (/^\s*@/.test(line)) {
        pendingTags.push(line);
      } else {
        if (pendingTags.length > 0) {
          preamble.push(...pendingTags);
          pendingTags = [];
        }
        preamble.push(line);
      }
      i++;
      continue;
    }

    if (/^\s*@/.test(line)) {
      pendingTags.push(line);
      i++;
      continue;
    }

    const exMatch = EXAMPLES_RE.exec(line);
    if (exMatch) {
      const exHeading = line.trimEnd();
      let j = i + 1;
      const pipeLines: string[] = [];
      while (j < lines.length && PIPE_ROW_RE.test(lines[j])) {
        pipeLines.push(lines[j]);
        j++;
      }
      const indent = pipeLines[0]?.match(/^\s*/)?.[0] ?? `${current.stepIndent}  `;
      flushPipeRun(pipeLines, indent, exHeading);
      i = j;
      continue;
    }

    if (PIPE_ROW_RE.test(line)) {
      let j = i;
      const pipeLines: string[] = [];
      while (j < lines.length && PIPE_ROW_RE.test(lines[j])) {
        pipeLines.push(lines[j]);
        j++;
      }
      const indent = pipeLines[0]?.match(/^\s*/)?.[0] ?? `${current.stepIndent}  `;
      flushPipeRun(pipeLines, indent);
      i = j;
      continue;
    }

    const stepMatch = STEP_RE.exec(line);
    if (stepMatch) {
      const [, stepWs, kw] = stepMatch;
      if (current[phase ?? 'given'].steps.length === 0) {
        current.stepIndent = stepWs || current.stepIndent;
      }
      const isPrimary = kw === 'Given' || kw === 'When' || kw === 'Then';
      if (isPrimary) {
        phase = kw.toLowerCase() as 'given' | 'when' | 'then';
      }
      const target = phase ?? 'given';
      const rest = line.slice(stepMatch[0].length).trim();
      const isFirstInPhase = current[target].steps.length === 0;
      const displayStep = isFirstInPhase && isPrimary ? rest : `${kw} ${rest}`.trim();
      current[target].steps.push(displayStep);
      i++;
      continue;
    }

    i++;
  }

  if (pendingTags.length > 0 && !current) {
    preamble.push(...pendingTags);
  }

  // Trim trailing blank lines from preamble
  while (preamble.length > 0 && preamble[preamble.length - 1].trim() === '') {
    preamble.pop();
  }

  const rows = scenarios.map((sc) => [
    acCellText(sc),
    phaseCellText(sc.given),
    phaseCellText(sc.when),
    phaseCellText(sc.then),
  ]);

  return {
    preamble,
    scenarios,
    table: {
      headers: ['AC', 'Given', 'When', 'Then'],
      alignments: ['left', 'left', 'left', 'left'],
      rows,
      freezeCols: 0,
      freezeRows: 0,
    },
    nestedById,
  };
}

function serializePhaseLines(
  cellValue: string,
  keyword: 'Given' | 'When' | 'Then',
  stepIndent: string,
  origPhase: GherkinPhaseData | undefined,
  nestedById: Map<string, NestedGherkinTable>,
  updatedNested?: Map<string, TableData>
): string[] {
  const out: string[] = [];
  const rawLines = cellValue
    .replace(/<br\s*\/?>/gi, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let stepIdx = 0;
  for (const line of rawLines) {
    const linkMatches = Array.from(line.matchAll(NESTED_LINK_RE));
    if (linkMatches.length > 0) {
      for (const m of linkMatches) {
        const nested = nestedById.get(m[1]);
        if (!nested) continue;
        const edited = updatedNested?.get(nested.id);
        out.push(...(edited ? serializePipeTableLines(edited, nested.indent) : nested.rawLines));
      }
      continue;
    }
    const hasStepKw = /^(Given|When|Then|And|But|\*)(?=\s|$)/i.test(line);
    if (hasStepKw) {
      out.push(`${stepIndent}${line}`);
    } else {
      const prefix = stepIdx === 0 ? keyword : 'And';
      out.push(`${stepIndent}${prefix} ${line}`);
    }
    stepIdx++;
  }

  if (origPhase?.docStrings.length) {
    for (const ds of origPhase.docStrings) {
      out.push(...ds);
    }
  }
  return out;
}

/** Serialize an edited `AC | Given | When | Then` table (plus any edited nested tables) back to Gherkin. */
export function serializeTableToGherkin(
  parsed: ParsedGherkinTable,
  updatedTable: TableData,
  updatedNested?: Map<string, TableData>
): string {
  const out: string[] = [...parsed.preamble];

  const findOrigForRow = (row: string[], rowIdx: number): GherkinScenarioRow | undefined => {
    for (const cell of row) {
      const m = NESTED_LINK_RE.exec(cell);
      NESTED_LINK_RE.lastIndex = 0;
      if (m) {
        const found = parsed.scenarios.find(
          (sc) =>
            sc.examples.some((e) => e.id === m[1]) ||
            sc.given.tables.some((t) => t.id === m[1]) ||
            sc.when.tables.some((t) => t.id === m[1]) ||
            sc.then.tables.some((t) => t.id === m[1])
        );
        if (found) return found;
      }
    }
    return parsed.scenarios[rowIdx];
  };

  updatedTable.rows.forEach((row, idx) => {
    const orig = findOrigForRow(row, idx);
    const indent = orig?.indent ?? (parsed.preamble.length > 0 ? '  ' : '');
    const stepIndent = orig?.stepIndent ?? `${indent}  `;

    if (out.length > 0 && out[out.length - 1].trim() !== '') {
      out.push('');
    }
    if (orig?.tags.length) {
      out.push(...orig.tags);
    }

    const acCell = (row[0] ?? '').replace(/<br\s*\/?>/gi, '\n');
    const exampleIds: string[] = [];
    const acTextLines = acCell
      .split('\n')
      .map((l) => {
        const ids = Array.from(l.matchAll(NESTED_LINK_RE)).map((m) => m[1]);
        exampleIds.push(...ids);
        return l.replace(NESTED_LINK_RE, '').trim();
      })
      .filter(Boolean);

    let headingLine = acTextLines[0] ?? orig?.heading ?? `AC ${idx + 1}:`;
    if (!ROW_HEADING_RE.test(headingLine)) {
      headingLine = `AC ${idx + 1}: ${headingLine}`;
    }
    out.push(`${indent}${headingLine}`);

    out.push(...serializePhaseLines(row[1] ?? '', 'Given', stepIndent, orig?.given, parsed.nestedById, updatedNested));
    out.push(...serializePhaseLines(row[2] ?? '', 'When', stepIndent, orig?.when, parsed.nestedById, updatedNested));
    out.push(...serializePhaseLines(row[3] ?? '', 'Then', stepIndent, orig?.then, parsed.nestedById, updatedNested));

    const exToEmit = exampleIds.length > 0
      ? exampleIds.map((id) => parsed.nestedById.get(id)).filter((x): x is NestedGherkinTable => Boolean(x))
      : orig?.examples ?? [];
    for (const ex of exToEmit) {
      if (ex.heading) out.push(ex.heading);
      const edited = updatedNested?.get(ex.id);
      out.push(...(edited ? serializePipeTableLines(edited, ex.indent) : ex.rawLines));
    }
  });

  return out.join('\n');
}
