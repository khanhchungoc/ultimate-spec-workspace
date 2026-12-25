/**
 * Example-based spec template extraction, matching, and parent-child relationship inference.
 * Learns filename, folder, frontmatter, and heading patterns from user-picked example files or folders.
 */
import {
  SPEC_LEVELS,
  type LearnedParentRule,
  type SpecFolderSetup,
  type SpecLevel,
  type SpecTemplateRule,
  type TemplateClueKind,
} from '../../shared/src/specs.ts';
import type { SpecItem } from './specBoard.ts';
import { extractAtxHeadings } from './markdown/headings.ts';
import { LINK_RE, MARKDOWN_RE, own, stemOf, words, type ParsedFile } from './specFile.ts';
import { baseName, parentDir } from './ui/fileManage.ts';

const GENERIC_FM_KEYS = new Set(['title', 'name', 'date', 'created', 'updated', 'tags', 'author', 'description', 'summary', 'draft']);
const LEVEL_PLURAL: Record<SpecLevel, string> = {
  initiative: 'Initiatives',
  epic: 'Epics',
  feature: 'Features',
  story: 'Stories',
};
const LEVEL_NAME: Record<SpecLevel, string> = {
  initiative: 'Initiative',
  epic: 'Epic',
  feature: 'Feature',
  story: 'Story',
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Generalizes a filename or folder stem into a reusable regex pattern + human label. */
function generalizeNamePattern(name: string, isFolder: boolean): { pattern?: string; label?: string; strong: boolean } {
  const noExt = isFolder ? name : name.replace(MARKDOWN_RE, '');
  const dotSuffix = !isFolder ? /\.([a-z][a-z0-9-]{1,15})$/i.exec(noExt) : null;
  if (dotSuffix) {
    return {
      pattern: `\\.${escapeRegExp(dotSuffix[1])}$`,
      label: `*.${dotSuffix[1]}.md`,
      strong: true,
    };
  }
  const prefixNum = /^([a-z][a-z0-9]*[-_])\d+[-_]/i.exec(noExt);
  if (prefixNum) {
    const p = prefixNum[1];
    return {
      pattern: `^${escapeRegExp(p)}\\d+[-_]`,
      label: `${p}<num>-*`,
      strong: true,
    };
  }
  const leadingNum = /^(\d+)[-_.]/.exec(noExt);
  if (leadingNum) {
    return {
      pattern: '^\\d+[-_.]',
      label: isFolder ? '<num>-*' : '<num>-*.md',
      strong: true,
    };
  }
  const prefixWord = /^(initiative|epic|feature|story|us|req|spec|prd)[-_]/i.exec(noExt);
  if (prefixWord) {
    return {
      pattern: `^${escapeRegExp(prefixWord[1])}[-_]`,
      label: `${prefixWord[1]}-*`,
      strong: true,
    };
  }
  if (!isFolder && /^(spec|epic|feature|story|initiative|overview|prd|requirements)$/i.test(noExt)) {
    return {
      pattern: `^${escapeRegExp(noExt)}$`,
      label: `${noExt}.md`,
      strong: true,
    };
  }
  return { strong: false };
}

/**
 * Generalizes a folder path: a folder that is there once per item becomes a wildcard. Those are folders with a
 * number, the folders in `itemFolders`, and with `stem` the last folder if it has the name of its file.
 */
function generalizeFolderPath(dir: string, stem = '', itemFolders: ReadonlySet<string> = new Set()): string | undefined {
  const parts = dir.split('/').filter(Boolean);
  if (parts.length === 0) return undefined;
  return parts
    .map((seg, i) => {
      if (itemFolders.has(parts.slice(0, i + 1).join('/'))) return '*';
      if (i > 0 && i === parts.length - 1 && seg.toLowerCase() === stem.toLowerCase()) return '*';
      const prefixNum = /^([a-z][a-z0-9]*[-_])\d+[-_]/i.exec(seg);
      if (prefixNum) return `${prefixNum[1]}*`;
      if (/^\d+[-_.]/.test(seg)) return '*';
      // `service-v1` stands next to `service-v2`.
      return seg.replace(/(\D)\d+$/, '$1*');
    })
    .join('/');
}

/** The name of a file up to its first dot: `booking` for `booking.epic.md`. */
const itemNameOf = (path: string): string => baseName(path).split('.')[0];

type Examples = Readonly<Partial<Record<SpecLevel, SpecTemplateRule>>>;

/**
 * Example folders that are found by their place only, so any folder at that place is an item. The file
 * `booking/booking.md` stands for its folder.
 */
const itemFoldersOf = (examples: Examples): ReadonlySet<string> =>
  new Set(
    Object.values(examples).flatMap((rule) => {
      if (rule.enabledClues?.includes('fileName')) return [];
      if (rule.exampleKind === 'folder') return [rule.examplePath];
      const dir = parentDir(rule.examplePath);
      return parentDir(dir) && baseName(dir).toLowerCase() === itemNameOf(rule.examplePath).toLowerCase() ? [dir] : [];
    })
  );

const locationOf = (rule: SpecTemplateRule, itemFolders?: ReadonlySet<string>): string | undefined =>
  generalizeFolderPath(parentDir(rule.examplePath), rule.exampleKind === 'file' ? itemNameOf(rule.examplePath) : '', itemFolders);

/**
 * Fits the examples to each other. With the folder `epics/checkout` as an epic, a story in it means a story in the
 * folder of any epic. Also writes the summaries again. A location that somebody changed by hand in the shared file
 * stays: it is not the one that `before` gives.
 */
export function fitExamples(examples: Examples, before: Examples = {}): Partial<Record<SpecLevel, SpecTemplateRule>> {
  const now = itemFoldersOf(examples);
  const then = itemFoldersOf(before);
  return Object.fromEntries(
    Object.entries(examples).map(([level, rule]) => {
      const learned = [locationOf(rule), locationOf(rule, then)].includes(rule.folderPattern);
      const folderPattern = learned ? locationOf(rule, now) : rule.folderPattern;
      const next = { ...rule, ...(folderPattern ? { folderPattern } : {}) };
      return [level, { ...next, summary: describeRule(next) }];
    })
  );
}

function matchesFolderPattern(candidateDir: string, pattern: string): boolean {
  const cParts = candidateDir.split('/').filter(Boolean);
  const pParts = pattern.split('/').filter(Boolean);
  if (cParts.length !== pParts.length) return false;
  for (let i = 0; i < pParts.length; i++) {
    const p = pParts[i];
    if (p === '*') continue;
    if (p.endsWith('*')) {
      // The star stands for a number: `v*` is `v2`, not `vision`.
      const start = p.slice(0, -1).toLowerCase();
      if (!cParts[i].toLowerCase().startsWith(start) || !/^\d/.test(cParts[i].slice(start.length))) return false;
    } else if (cParts[i].toLowerCase() !== p.toLowerCase()) {
      return false;
    }
  }
  return true;
}

function extractHeadingPrefix(body: string): string | undefined {
  for (const line of body.split('\n').slice(0, 30)) {
    const h = extractAtxHeadings(line)[0];
    if (!h || h.depth !== 1) continue;
    const text = h.text.replace(/[`*]/g, '').trim();
    const m = /^([A-Za-z]+[- ]?\d*\s*[:–—-]\s*)/.exec(text);
    if (m) return m[1].replace(/\d+/g, '').trim();
    return undefined;
  }
  return undefined;
}

/** Extracts a template rule from a user-picked example file or folder. */
export function extractTemplateRule(
  examplePath: string,
  exampleKind: 'file' | 'folder',
  files: readonly ParsedFile[]
): SpecTemplateRule {
  const enabledClues: TemplateClueKind[] = [];
  const summaryParts: string[] = [];

  if (exampleKind === 'folder') {
    const name = baseName(examplePath);
    const parent = parentDir(examplePath);
    const nameGen = generalizeNamePattern(name, true);
    const folderPattern = generalizeFolderPath(parent);
    if (nameGen.pattern) {
      enabledClues.push('fileName');
      summaryParts.push(`folders like "${nameGen.label}"`);
    }
    if (folderPattern) {
      enabledClues.push('folderPattern');
      summaryParts.push(`inside "${baseName(folderPattern)}"`);
    }
    const unsure = !nameGen.strong;
    const summary = summaryParts.length > 0
      ? `Matches ${summaryParts.join(' ')}`
      : `Matches sibling folders like "${name}"`;
    return {
      examplePath,
      exampleKind: 'folder',
      ...(nameGen.pattern ? { fileNamePattern: nameGen.pattern } : {}),
      ...(folderPattern ? { folderPattern } : {}),
      enabledClues,
      unsure,
      summary,
    };
  }

  const file = files.find((f) => f.path === examplePath);
  const nameGen = generalizeNamePattern(baseName(examplePath), false);
  const folderPattern = generalizeFolderPath(parentDir(examplePath), itemNameOf(examplePath));
  const fmType = file?.fields.text('type', 'kind', 'category') || undefined;
  const fmKeys = file
    ? file.fields.keys().filter((k) => !GENERIC_FM_KEYS.has(k) && k !== 'type' && k !== 'kind' && k !== 'category').slice(0, 6)
    : [];
  const headingPrefix = file ? extractHeadingPrefix(file.body) : undefined;

  let strongSignals = 0;
  if (nameGen.pattern) {
    enabledClues.push('fileName');
    summaryParts.push(`files like "${nameGen.label}"`);
    if (nameGen.strong) strongSignals++;
  }
  if (fmType) {
    enabledClues.push('frontmatterType');
    summaryParts.push(`type "${fmType}"`);
    strongSignals += 2;
  }
  if (folderPattern) {
    enabledClues.push('folderPattern');
    summaryParts.push(`in "${baseName(folderPattern)}"`);
    strongSignals++;
  }
  if (fmKeys.length >= 2) {
    enabledClues.push('frontmatterKeys');
    strongSignals++;
  }
  if (headingPrefix) {
    enabledClues.push('headingPrefix');
    summaryParts.push(`heading "${headingPrefix}…"`);
    strongSignals++;
  }

  const unsure = strongSignals < 2;
  const summary = summaryParts.length > 0
    ? `Matches ${summaryParts.slice(0, 2).join(' · ')}`
    : `Matches Markdown files like "${baseName(examplePath)}"`;

  return {
    examplePath,
    exampleKind: 'file',
    ...(nameGen.pattern ? { fileNamePattern: nameGen.pattern } : {}),
    ...(folderPattern ? { folderPattern } : {}),
    ...(fmType ? { frontmatterType: fmType } : {}),
    ...(fmKeys.length > 0 ? { frontmatterKeys: fmKeys } : {}),
    ...(headingPrefix ? { headingPrefix } : {}),
    enabledClues,
    unsure,
    summary,
  };
}

/** True when the user's examples alone decide what a spec is: no framework rules, and no level of a folder. */
export const usesExamples = (setup: SpecFolderSetup): boolean => setup.autoDetect === false;

/** The levels of folders without the ones that would overrule an example. */
export const onlyIgnored = (levels: SpecFolderSetup['levels']): SpecFolderSetup['levels'] =>
  Object.fromEntries(Object.entries(levels ?? {}).filter(([, level]) => level === 'ignore'));

/** The clues of a rule that can match something. */
export function cluesOf(rule: SpecTemplateRule): TemplateClueKind[] {
  const has: [TemplateClueKind, unknown][] = [
    ['fileName', rule.fileNamePattern],
    ['folderPattern', rule.folderPattern],
    ['frontmatterType', rule.frontmatterType],
    ['frontmatterKeys', rule.frontmatterKeys?.length],
    ['headingPrefix', rule.headingPrefix],
  ];
  return has.flatMap(([clue, value]) => (value ? [clue] : []));
}

/** What the rule finds now, in plain words. The saved `summary` does not follow later changes to the clues. */
export function describeRule(rule: SpecTemplateRule): string {
  const active = new Set(rule.enabledClues ?? []);
  const isFolder = rule.exampleKind === 'folder';
  const on = cluesOf(rule).filter((clue) => active.has(clue));
  const what = isFolder ? 'folder' : 'file';
  if (on.length === 0) return `Only this ${what}`;
  const parts: string[] = [];
  if (on.includes('fileName')) {
    const label = generalizeNamePattern(baseName(rule.examplePath), isFolder).label;
    parts.push(label ? `named like ${label}` : 'with a similar name');
  }
  if (on.includes('folderPattern')) parts.push(`in ${rule.folderPattern!.split('/').slice(-2).join('/')}`);
  if (on.includes('frontmatterType')) parts.push(`with type "${rule.frontmatterType}"`);
  if (on.includes('frontmatterKeys')) parts.push(`with the fields ${rule.frontmatterKeys!.slice(0, 3).join(', ')}`);
  if (on.includes('headingPrefix')) parts.push(`with a title that starts with "${rule.headingPrefix}"`);
  return `Every ${what} ${parts.join(', ')}`;
}

function isIgnoredBySetup(path: string, setup: SpecFolderSetup): boolean {
  const parts = path.split('/').filter(Boolean);
  for (let i = parts.length; i > 0; i--) {
    const dir = parts.slice(0, i).join('/');
    if (own(setup.levels, dir) === 'ignore') return true;
  }
  return false;
}

function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

function matchesFileTemplate(file: ParsedFile, rule: SpecTemplateRule): string | null {
  if (file.path === rule.examplePath) return 'Picked example';
  const active = new Set<TemplateClueKind>(rule.enabledClues ?? []);
  if (active.size === 0) return null;

  const reasons: string[] = [];
  if (active.has('frontmatterType') && rule.frontmatterType) {
    const actual = file.fields.text('type', 'kind', 'category');
    if (actual.toLowerCase() !== rule.frontmatterType.toLowerCase()) return null;
    reasons.push(`type "${rule.frontmatterType}"`);
  }
  if (active.has('fileName') && rule.fileNamePattern) {
    const re = safeRegex(rule.fileNamePattern);
    const noExt = baseName(file.path).replace(MARKDOWN_RE, '');
    if (!re || !re.test(noExt)) return null;
    reasons.push('filename pattern');
  }
  if (active.has('folderPattern') && rule.folderPattern) {
    if (!matchesFolderPattern(parentDir(file.path), rule.folderPattern)) return null;
    reasons.push('folder pattern');
  }
  if (active.has('frontmatterKeys') && rule.frontmatterKeys?.length) {
    const fileKeys = new Set(file.fields.keys());
    const hits = rule.frontmatterKeys.filter((k) => fileKeys.has(k));
    const needed = Math.min(2, rule.frontmatterKeys.length);
    if (hits.length < needed) return null;
    reasons.push('frontmatter fields');
  }
  if (active.has('headingPrefix') && rule.headingPrefix) {
    const prefix = extractHeadingPrefix(file.body);
    if (!prefix || prefix.toLowerCase() !== rule.headingPrefix.toLowerCase()) return null;
    reasons.push(`heading "${rule.headingPrefix}"`);
  }
  return reasons.length > 0 ? `Matched by ${reasons.join(' + ')}` : null;
}

function matchesFolderTemplate(dir: string, rule: SpecTemplateRule): string | null {
  if (dir === rule.examplePath) return 'Picked example folder';
  const active = new Set<TemplateClueKind>(rule.enabledClues ?? []);
  if (active.size === 0) return null;
  const reasons: string[] = [];
  if (active.has('folderPattern') && rule.folderPattern) {
    if (!matchesFolderPattern(parentDir(dir), rule.folderPattern)) return null;
    reasons.push('parent folder pattern');
  }
  if (active.has('fileName') && rule.fileNamePattern) {
    const re = safeRegex(rule.fileNamePattern);
    if (!re || !re.test(baseName(dir))) return null;
    reasons.push('folder name pattern');
  }
  return reasons.length > 0 ? `Matched by ${reasons.join(' + ')}` : null;
}

/** Scans files and folders against all configured example templates (respecting Ignore rules). */
export function matchTemplateLevels(
  files: readonly ParsedFile[],
  allDirs: readonly string[],
  setup: SpecFolderSetup
): {
  fileLevels: Map<string, SpecLevel>;
  folderItems: Map<string, SpecLevel>;
  matchReasons: Map<string, string>;
} {
  const fileLevels = new Map<string, SpecLevel>();
  const folderItems = new Map<string, SpecLevel>();
  const matchReasons = new Map<string, string>();
  const templates = setup.templates;
  if (!templates) return { fileLevels, folderItems, matchReasons };

  const dirSet = new Set(allDirs.filter(Boolean));
  for (const level of SPEC_LEVELS) {
    const rule = templates[level];
    if (rule?.exampleKind === 'folder' && rule.examplePath) dirSet.add(rule.examplePath);
  }

  const picked = SPEC_LEVELS.flatMap((level) => (templates[level]?.examplePath ? [{ level, rule: templates[level]! }] : []));
  const paths = new Set(files.map((file) => file.path));
  // An example always has its own level, also if a wider example of another level matches it.
  for (const { level, rule } of picked) {
    const { examplePath, exampleKind } = rule;
    if (isIgnoredBySetup(examplePath, setup)) continue;
    if (exampleKind === 'file' && !paths.has(examplePath)) continue;
    (exampleKind === 'folder' ? folderItems : fileLevels).set(examplePath, level);
    matchReasons.set(examplePath, 'Picked example');
  }
  // The rule with the most clues goes first. On a tie, a folder is more often a high level, and a file a low one.
  const clueCount = (rule: SpecTemplateRule): number => cluesOf(rule).filter((clue) => rule.enabledClues?.includes(clue)).length;
  const byClues = [...picked].sort((a, b) => clueCount(b.rule) - clueCount(a.rule));
  const byCluesLowFirst = [...picked].reverse().sort((a, b) => clueCount(b.rule) - clueCount(a.rule));
  for (const { level, rule } of byClues) {
    if (rule.exampleKind !== 'folder') continue;
    for (const dir of dirSet) {
      if (folderItems.has(dir) || isIgnoredBySetup(dir, setup)) continue;
      const reason = matchesFolderTemplate(dir, rule);
      if (!reason) continue;
      folderItems.set(dir, level);
      matchReasons.set(dir, reason);
    }
  }
  /** `checkout/checkout.md` is about the epic `checkout`, so it is no story in it. */
  const isAboutFolder = (path: string): boolean => {
    const dir = parentDir(path);
    const name = itemNameOf(path).toLowerCase();
    return folderItems.has(dir) && (name === baseName(dir).toLowerCase() || name === 'readme' || name === 'index');
  };
  for (const { level, rule } of byCluesLowFirst) {
    if (rule.exampleKind !== 'file') continue;
    for (const file of files) {
      if (fileLevels.has(file.path) || isIgnoredBySetup(file.path, setup) || isAboutFolder(file.path)) continue;
      const reason = matchesFileTemplate(file, rule);
      if (!reason) continue;
      fileLevels.set(file.path, level);
      matchReasons.set(file.path, reason);
    }
  }
  return { fileLevels, folderItems, matchReasons };
}

function parentTokensOf(rule: SpecTemplateRule, files: readonly ParsedFile[]): Set<string> {
  const tokens = new Set<string>();
  const name = baseName(rule.examplePath).replace(MARKDOWN_RE, '');
  if (name) tokens.add(name.toLowerCase());
  const stem = stemOf(rule.examplePath);
  if (stem) tokens.add(stem.toLowerCase());
  if (rule.exampleKind === 'file') {
    const file = files.find((f) => f.path === rule.examplePath);
    const id = file?.fields.text('id', 'key', 'code');
    if (id) tokens.add(id.toLowerCase());
    const folder = baseName(parentDir(rule.examplePath));
    if (folder) tokens.add(folder.toLowerCase());
  }
  return tokens;
}

function idPrefixOf(path: string, file: ParsedFile | undefined): string {
  const id = file?.fields.text('id', 'key', 'code') || '';
  if (id) return id.toLowerCase();
  const base = baseName(path).replace(MARKDOWN_RE, '');
  const m = /^([a-z]+-\d+|\d+)/i.exec(base);
  return m ? m[1].toLowerCase() : '';
}

/** Infers parent-child relationship rules between picked example files/folders. */
export function inferParentRules(
  templates: Readonly<Partial<Record<SpecLevel, SpecTemplateRule>>>,
  files: readonly ParsedFile[]
): LearnedParentRule[] {
  const picked = SPEC_LEVELS.flatMap((level) => (templates[level]?.examplePath ? [{ level, rule: templates[level]! }] : []));
  const rules: LearnedParentRule[] = [];

  for (let c = 1; c < picked.length; c++) {
    const child = picked[c];
    const childFile = child.rule.exampleKind === 'file' ? files.find((f) => f.path === child.rule.examplePath) : undefined;
    // Check nearest higher picked level first, then higher ancestors.
    for (let p = c - 1; p >= 0; p--) {
      const parent = picked[p];
      const parentScopeDir = parent.rule.exampleKind === 'folder' ? parent.rule.examplePath : parentDir(parent.rule.examplePath);
      const childPath = child.rule.examplePath;

      // 1. Folder nesting (child lives inside parent's folder).
      if (parentScopeDir && childPath !== parentScopeDir && childPath.startsWith(`${parentScopeDir}/`)) {
        rules.push({
          childLevel: child.level,
          parentLevel: parent.level,
          kind: 'folderNesting',
          summary: `${LEVEL_PLURAL[child.level]} live inside their ${LEVEL_NAME[parent.level]} folder`,
        });
        break;
      }

      // 2. Frontmatter field matching parent ID, stem, or folder name.
      if (childFile) {
        const tokens = parentTokensOf(parent.rule, files);
        let matchedField: string | undefined;
        for (const key of childFile.fields.keys()) {
          if (GENERIC_FM_KEYS.has(key) || key === 'id' || key === 'type' || key === 'status') continue;
          const val = childFile.fields.text(key).toLowerCase();
          if (val && [...tokens].some((tok) => tok.length >= 2 && (val === tok || val.includes(tok)))) {
            matchedField = key;
            break;
          }
        }
        if (matchedField) {
          rules.push({
            childLevel: child.level,
            parentLevel: parent.level,
            kind: 'field',
            fieldName: matchedField,
            summary: `${LEVEL_PLURAL[child.level]} link to their ${LEVEL_NAME[parent.level]} via the "${matchedField}" field`,
          });
          break;
        }

        // 3. Direct Markdown link from child to parent file.
        if (parent.rule.exampleKind === 'file') {
          const parentName = baseName(parent.rule.examplePath).toLowerCase();
          const links = [...childFile.body.matchAll(LINK_RE)].map((m) => (m[1] ?? m[2] ?? '').toLowerCase());
          if (links.some((href) => href.endsWith(parentName))) {
            rules.push({
              childLevel: child.level,
              parentLevel: parent.level,
              kind: 'link',
              summary: `${LEVEL_PLURAL[child.level]} link to their ${LEVEL_NAME[parent.level]} with Markdown links`,
            });
            break;
          }
        }
      }

      // 4. Shared ID prefix (e.g. EP-01 -> EP-01-S01 or 01 -> 01.1).
      const parentFile = parent.rule.exampleKind === 'file' ? files.find((f) => f.path === parent.rule.examplePath) : undefined;
      const pPrefix = idPrefixOf(parent.rule.examplePath, parentFile);
      const cPrefix = idPrefixOf(child.rule.examplePath, childFile);
      if (pPrefix && cPrefix && cPrefix !== pPrefix && cPrefix.startsWith(pPrefix)) {
        rules.push({
          childLevel: child.level,
          parentLevel: parent.level,
          kind: 'idPrefix',
          summary: `${LEVEL_PLURAL[child.level]} match their ${LEVEL_NAME[parent.level]} by ID prefix`,
        });
        break;
      }
    }
  }
  return rules;
}

/** Applies learned parent-child rules to detected items (including folder-only parents). */
export function applyLearnedParentRules(
  items: Map<string, SpecItem>,
  sources: ReadonlyMap<string, ParsedFile>,
  parentRules: readonly LearnedParentRule[] | undefined
): void {
  if (!parentRules || parentRules.length === 0) return;

  const byLevel = new Map<SpecLevel, SpecItem[]>();
  for (const item of items.values()) {
    let list = byLevel.get(item.level);
    if (!list) byLevel.set(item.level, (list = []));
    list.push(item);
  }

  for (const rule of parentRules) {
    const parents = byLevel.get(rule.parentLevel) ?? [];
    const children = byLevel.get(rule.childLevel) ?? [];
    if (parents.length === 0 || children.length === 0) continue;

    for (const child of children) {
      if (child.parentReason === 'setup') continue;
      let found: SpecItem | null = null;

      if (rule.kind === 'folderNesting') {
        const childPath = child.path ?? child.key;
        let bestLen = -1;
        for (const p of parents) {
          const pDir = p.path === null ? p.key : parentDir(p.path);
          if (pDir && childPath !== pDir && childPath.startsWith(`${pDir}/`) && pDir.length > bestLen) {
            bestLen = pDir.length;
            found = p;
          }
        }
      } else if (rule.kind === 'field' && rule.fieldName && child.path) {
        const src = sources.get(child.path);
        const val = src?.fields.text(rule.fieldName).toLowerCase() ?? '';
        if (val) {
          found =
            parents.find((p) => {
              const pId = p.id.toLowerCase();
              const pStem = (p.path ? stemOf(p.path) : baseName(p.key)).toLowerCase();
              const pTitle = words(p.title);
              return (pId && val === pId) || (pStem && (val === pStem || val.includes(pStem))) || (pTitle && words(val) === pTitle);
            }) ?? null;
        }
      } else if (rule.kind === 'idPrefix') {
        const cPrefix = idPrefixOf(child.path ?? child.key, child.path ? sources.get(child.path) : undefined);
        let bestLen = 0;
        for (const p of parents) {
          const pPrefix = idPrefixOf(p.path ?? p.key, p.path ? sources.get(p.path) : undefined);
          if (pPrefix && cPrefix.startsWith(pPrefix) && pPrefix.length > bestLen) {
            bestLen = pPrefix.length;
            found = p;
          }
        }
      }

      if (found && found.key !== child.key) {
        child.parent = found.key;
        child.parentReason = rule.kind === 'folderNesting' ? 'folder' : rule.kind === 'field' ? 'field' : 'number';
      }
    }
  }
}
