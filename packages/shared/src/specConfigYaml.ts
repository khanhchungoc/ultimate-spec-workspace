/**
 * Reads and writes `.spec-explorer.yaml` at the workspace root so teams can commit
 * and share their Spec folders, Ignore rules, example templates, and parent-child links.
 * Pure TypeScript with no external YAML dependency.
 */
import {
  SPEC_LEVELS,
  type LearnedParentRule,
  type SpecFolderSetup,
  type SpecLevel,
  type SpecTemplateRule,
  type TemplateClueKind,
} from './specs.ts';

const VALID_LEVELS = new Set<string>(SPEC_LEVELS);
const VALID_CLUES = new Set<string>(['folderPattern', 'fileName', 'frontmatterType', 'frontmatterKeys', 'headingPrefix']);
const VALID_PARENT_KINDS = new Set<string>(['folderNesting', 'field', 'link', 'idPrefix']);

export function yamlScalar(value: string): string {
  if (/^[A-Za-z0-9_./*-]+$/.test(value) && value !== 'true' && value !== 'false' && value !== 'null') {
    return value;
  }
  return JSON.stringify(value);
}

export function unquoteYaml(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

export function parseInlineStringList(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return [];
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < inner.length) {
        cur += ch + inner[++i];
      } else if (ch === quote) {
        cur += ch;
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ',') {
      if (cur.trim()) out.push(unquoteYaml(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(unquoteYaml(cur));
  return out;
}

/** True if these settings have choices of their own, so the team's file does not replace them. */
export function hasLocalSpecChoices(setup: SpecFolderSetup | undefined): boolean {
  return Boolean(
    setup?.autoDetect === false ||
      Object.keys(setup?.levels ?? {}).length > 0 ||
      Object.keys(setup?.templates ?? {}).length > 0
  );
}

/** Formats a SpecFolderSetup into a clearly commented `.spec-explorer.yaml` file. */
export function serializeSpecConfigYaml(setup: SpecFolderSetup): string {
  const lines: string[] = [
    '# Ultimate Spec Explorer — Workspace Spec Configuration',
    '#',
    '# Commit this file to your repository so teammates share the same',
    '# Specs sidebar and Spec Board setup automatically.',
    '# Saving here never edits or moves any of your Markdown files.',
    '',
    '# Detection mode:',
    '#   true  = Automatic detection scans included folders using built-in rules.',
    '#   false = Custom mode uses the example templates below. Of the folder rules, only "ignore" counts then.',
    `autoDetect: ${setup.autoDetect === false ? 'false' : 'true'}`,
  ];

  const roots = (setup.roots ?? []).filter(Boolean);
  if (roots.length > 0) {
    lines.push(
      '',
      '# Limit spec scanning to these root folders (omit to scan the whole workspace).',
      'roots:'
    );
    for (const root of roots) lines.push(`  - ${yamlScalar(root)}`);
  }

  const levelEntries = Object.entries(setup.levels ?? {}).sort(([a], [b]) => a.localeCompare(b));
  if (levelEntries.length > 0) {
    lines.push(
      '',
      '# Folder rules:',
      '#   ignore     = Hide this folder and all subfolders from Specs and the Board.',
      '#   initiative / epic / feature / story = Treat Markdown files in this folder as that level.',
      'levels:'
    );
    for (const [folder, level] of levelEntries) {
      lines.push(`  ${yamlScalar(folder)}: ${level}`);
    }
  }

  const templateEntries = SPEC_LEVELS.flatMap((level) => {
    const rule = setup.templates?.[level];
    return rule ? ([[level, rule]] as const) : [];
  });
  if (templateEntries.length > 0) {
    lines.push(
      '',
      '# Example templates:',
      '#   Each level stores the picked example file or folder and the pattern learned from it.',
      '#   Scanning keeps working even if the original example file is later renamed or deleted.',
      'templates:'
    );
    for (const [level, rule] of templateEntries) {
      lines.push(`  ${level}:`);
      lines.push(`    examplePath: ${yamlScalar(rule.examplePath)}`);
      lines.push(`    exampleKind: ${rule.exampleKind}`);
      if (rule.fileNamePattern) lines.push(`    fileNamePattern: ${yamlScalar(rule.fileNamePattern)}`);
      if (rule.folderPattern) lines.push(`    folderPattern: ${yamlScalar(rule.folderPattern)}`);
      if (rule.frontmatterType) lines.push(`    frontmatterType: ${yamlScalar(rule.frontmatterType)}`);
      if (rule.frontmatterKeys?.length) {
        lines.push(`    frontmatterKeys: [${rule.frontmatterKeys.map(yamlScalar).join(', ')}]`);
      }
      if (rule.headingPrefix) lines.push(`    headingPrefix: ${yamlScalar(rule.headingPrefix)}`);
      if (rule.enabledClues?.length) {
        lines.push(`    enabledClues: [${rule.enabledClues.map(yamlScalar).join(', ')}]`);
      }
      if (rule.unsure) lines.push(`    unsure: true`);
      lines.push(`    summary: ${yamlScalar(rule.summary)}`);
    }
  }

  const parentRules = setup.parentRules ?? [];
  if (parentRules.length > 0) {
    lines.push(
      '',
      '# Learned parent-child relationships between spec levels:',
      'parentRules:'
    );
    for (const rule of parentRules) {
      lines.push(`  - childLevel: ${rule.childLevel}`);
      lines.push(`    parentLevel: ${rule.parentLevel}`);
      lines.push(`    kind: ${rule.kind}`);
      if (rule.fieldName) lines.push(`    fieldName: ${yamlScalar(rule.fieldName)}`);
      lines.push(`    summary: ${yamlScalar(rule.summary)}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

function splitKeyValue(line: string): [string, string] | null {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && quote === '"') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ':') {
      return [unquoteYaml(line.slice(0, i)), line.slice(i + 1).trim()];
    }
  }
  return null;
}

/** Parses `.spec-explorer.yaml` into a SpecFolderSetup, or null if empty/invalid. */
export function parseSpecConfigYaml(text: string): SpecFolderSetup | null {
  const roots: string[] = [];
  const levels: Record<string, SpecLevel | 'ignore'> = {};
  const templates: Partial<Record<SpecLevel, SpecTemplateRule>> = {};
  const parentRules: LearnedParentRule[] = [];
  let autoDetect: boolean | undefined;

  let section: '' | 'roots' | 'levels' | 'templates' | 'parentRules' = '';
  let currentLevel: SpecLevel | null = null;
  let currentParent: Partial<LearnedParentRule> | null = null;
  let sawAny = false;

  const flushParent = () => {
    if (
      currentParent &&
      currentParent.childLevel &&
      currentParent.parentLevel &&
      currentParent.kind &&
      currentParent.summary
    ) {
      parentRules.push(currentParent as LearnedParentRule);
    }
    currentParent = null;
  };

  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = rawLine.length - rawLine.trimStart().length;

    if (indent === 0) {
      flushParent();
      currentLevel = null;
      const kv = splitKeyValue(trimmed);
      if (!kv) continue;
      const [key, val] = kv;
      if (key === 'autoDetect') {
        autoDetect = val !== 'false';
        sawAny = true;
        section = '';
      } else if (key === 'roots' || key === 'levels' || key === 'templates' || key === 'parentRules') {
        section = key;
        sawAny = true;
      } else {
        section = '';
      }
      continue;
    }

    if (section === 'roots' && trimmed.startsWith('- ')) {
      const val = unquoteYaml(trimmed.slice(2));
      if (val) roots.push(val);
    } else if (section === 'levels') {
      const kv = splitKeyValue(trimmed);
      if (!kv) continue;
      const [folder, val] = kv;
      const cleanVal = unquoteYaml(val);
      if (cleanVal === 'ignore' || VALID_LEVELS.has(cleanVal)) {
        levels[folder] = cleanVal as SpecLevel | 'ignore';
      }
    } else if (section === 'templates') {
      if (indent === 2) {
        const kv = splitKeyValue(trimmed);
        const lvl = kv?.[0] ?? '';
        if (VALID_LEVELS.has(lvl)) {
          currentLevel = lvl as SpecLevel;
          templates[currentLevel] = { examplePath: '', exampleKind: 'file', summary: '' };
        } else {
          currentLevel = null;
        }
      } else if (indent >= 4 && currentLevel && templates[currentLevel]) {
        const kv = splitKeyValue(trimmed);
        if (!kv) continue;
        const [k, v] = kv;
        const rule = templates[currentLevel]!;
        if (k === 'examplePath') rule.examplePath = unquoteYaml(v);
        else if (k === 'exampleKind') rule.exampleKind = unquoteYaml(v) === 'folder' ? 'folder' : 'file';
        else if (k === 'fileNamePattern') rule.fileNamePattern = unquoteYaml(v);
        else if (k === 'folderPattern') rule.folderPattern = unquoteYaml(v);
        else if (k === 'frontmatterType') rule.frontmatterType = unquoteYaml(v);
        else if (k === 'frontmatterKeys') rule.frontmatterKeys = parseInlineStringList(v);
        else if (k === 'headingPrefix') rule.headingPrefix = unquoteYaml(v);
        else if (k === 'enabledClues') {
          rule.enabledClues = parseInlineStringList(v).filter((c) => VALID_CLUES.has(c)) as TemplateClueKind[];
        } else if (k === 'unsure') rule.unsure = v === 'true';
        else if (k === 'summary') rule.summary = unquoteYaml(v);
      }
    } else if (section === 'parentRules') {
      if (trimmed.startsWith('- ')) {
        flushParent();
        currentParent = {};
        const kv = splitKeyValue(trimmed.slice(2).trim());
        if (kv) applyParentField(currentParent, kv[0], kv[1]);
      } else if (currentParent) {
        const kv = splitKeyValue(trimmed);
        if (kv) applyParentField(currentParent, kv[0], kv[1]);
      }
    }
  }
  flushParent();

  if (!sawAny) return null;
  for (const level of SPEC_LEVELS) {
    if (templates[level] && !templates[level]!.examplePath) delete templates[level];
  }
  return {
    ...(autoDetect !== undefined ? { autoDetect } : {}),
    ...(roots.length > 0 ? { roots } : {}),
    ...(Object.keys(levels).length > 0 ? { levels } : {}),
    ...(Object.keys(templates).length > 0 ? { templates } : {}),
    ...(parentRules.length > 0 ? { parentRules } : {}),
  };
}

function applyParentField(target: Partial<LearnedParentRule>, key: string, rawVal: string): void {
  const val = unquoteYaml(rawVal);
  if (key === 'childLevel' && VALID_LEVELS.has(val)) target.childLevel = val as SpecLevel;
  else if (key === 'parentLevel' && VALID_LEVELS.has(val)) target.parentLevel = val as SpecLevel;
  else if (key === 'kind' && VALID_PARENT_KINDS.has(val)) target.kind = val as LearnedParentRule['kind'];
  else if (key === 'fieldName') target.fieldName = val;
  else if (key === 'summary') target.summary = val;
}
