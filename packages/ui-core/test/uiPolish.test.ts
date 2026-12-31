import test from 'node:test';
import { settingsMenuHtml } from '../src/ui/settingsMenuHtml.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseYamlFrontmatter, renderBlockHtml, statusTone, tagTone } from '../src/markdown/renderer.ts';
import { applyRootTheme } from '../src/ui/rootTheme.ts';
import { mountDiagramCard } from '../src/diagrams/diagramRouter.ts';
import {
  getSectionLineRange,
  getSectionMoveTargets,
  moveBlockLines,
  parseSpecBlocks,
} from '../src/markdown/parser.ts';
import { computeSpecDiff } from '../src/diff/diffEngine.ts';
import { iconSvg } from '../src/ui/icons.ts';
import { readAppCss } from './helpers/appCss.ts';
import { appToolbarHtml } from '../src/ui/appToolbarHtml.ts';

test('renderBlockHtml renders inline IMPORTANT<br> and WARNING<br> callouts as styled alerts', () => {
  const impHtml = renderBlockHtml({
    id: 'b-imp',
    type: 'blockquote',
    startLine: 3,
    endLine: 3,
    raw: '> IMPORTANT<br>All **MUST** requirements apply.',
  });
  assert.ok(impHtml.includes('class="spec-alert spec-alert-important"'));
  assert.ok(impHtml.includes('<span class="spec-alert-label">Important</span>'));
  assert.ok(impHtml.includes('class="spec-alert-icon"'));
  assert.ok(impHtml.includes('<div class="spec-alert-body">'));
  assert.ok(impHtml.includes('<strong>MUST</strong>'));

  const warnHtml = renderBlockHtml({
    id: 'b-warn',
    type: 'blockquote',
    startLine: 39,
    endLine: 39,
    raw: '> WARNING<br>Dual control required.',
  });
  assert.ok(warnHtml.includes('class="spec-alert spec-alert-warning"'));
  assert.ok(warnHtml.includes('<span class="spec-alert-label">Warning</span>'));
});

test('renderBlockHtml hides plain and table-config HTML comments while keeping spec comments', () => {
  const cfgHtml = renderBlockHtml({
    id: 'b-cfg',
    type: 'htmlComment',
    startLine: 49,
    endLine: 49,
    raw: '<!-- table-config: freeze=2 widths=90,180 -->',
  });
  assert.equal(cfgHtml, '');

  const plainHtml = renderBlockHtml({
    id: 'b-plain',
    type: 'htmlComment',
    startLine: 50,
    endLine: 50,
    raw: '<!-- arbitrary html comment -->',
  });
  assert.equal(plainHtml, '');

  const noteHtml = renderBlockHtml({
    id: 'b-note',
    type: 'htmlComment',
    startLine: 51,
    endLine: 51,
    raw: '<!-- @comment[open]: reviewer note -->',
  });
  assert.ok(noteHtml.includes('Comment'));
  assert.ok(noteHtml.includes('class="spec-comment-pill"'));
});

test('renderBlockHtml renders standalone image paragraph as figure and omits empty caption', () => {
  const withAlt = renderBlockHtml({
    id: 'b-img-1',
    type: 'paragraph',
    startLine: 12,
    endLine: 12,
    raw: '![Flow](./assets/flow.png)',
  });
  assert.ok(withAlt.includes('<figure class="spec-image-figure">'));
  assert.ok(withAlt.includes('<figcaption class="spec-image-caption">Flow</figcaption>'));

  const noAlt = renderBlockHtml({
    id: 'b-img-2',
    type: 'paragraph',
    startLine: 13,
    endLine: 13,
    raw: '![](./assets/flow.png)',
  });
  assert.ok(noAlt.includes('<figure class="spec-image-figure">'));
  assert.ok(!noAlt.includes('<figcaption'));
});

test('renderBlockHtml renders table wrapper with keyboard-scrollable region attributes', () => {
  const html = renderBlockHtml({
    id: 'b-tbl',
    type: 'table',
    startLine: 50,
    endLine: 52,
    raw: '| ID | Name |\n| :--- | :--- |\n| 1 | A |',
    table: {
      headers: ['ID', 'Name'],
      alignments: ['left', 'left'],
      rows: [['1', 'A']],
      freezeCols: 1,
    },
  });
  assert.ok(html.includes('tabindex="0"'));
  assert.ok(html.includes('role="region"'));
  assert.ok(html.includes('aria-label="Specification table"'));
});

test('iconSvg emits accessible SVG without emojis', () => {
  const svg = iconSvg('trash', 16);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('aria-hidden="true"'));
  assert.ok(svg.includes('class="sb-icon"'));
  assert.ok(!svg.includes('🗑'));
});

test('mountDiagramCard omits Edit Source action for offline mermaid fallback', () => {
  const listeners = new Map<string, Array<(evt?: unknown) => void>>();
  const makeEl = (tag: string): any => {
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    const children: any[] = [];
    let text = '';
    const el: any = {
      tagName: tag.toUpperCase(),
      children,
      style: {},
      classList: {
        add: (...c: string[]) => c.forEach((x) => classes.add(x)),
        remove: (...c: string[]) => c.forEach((x) => classes.delete(x)),
        toggle: (c: string, force?: boolean) => {
          const next = force ?? !classes.has(c);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        },
        contains: (c: string) => classes.has(c),
      },
      set className(v: string) {
        classes.clear();
        v.split(/\s+/).filter(Boolean).forEach((x) => classes.add(x));
      },
      get className() {
        return Array.from(classes).join(' ');
      },
      set textContent(v: string) {
        text = v;
      },
      get textContent() {
        return text || children.map((c) => c.textContent).join('');
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      appendChild: (c: any) => {
        children.push(c);
        return c;
      },
      addEventListener: (ev: string, fn: (evt?: unknown) => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      removeEventListener: () => {},
      remove: () => {},
      querySelectorAll: () => [],
      _children: children,
      _attrs: attrs,
    };
    return el;
  };

  const docMock: any = {
    createElement: (tag: string) => Object.assign(makeEl(tag), { ownerDocument: docMock }),
    body: makeEl('body'),
    addEventListener: () => {},
    removeEventListener: () => {},
    fullscreenElement: null,
  };
  const host = makeEl('div');
  host.ownerDocument = docMock;

  let edited = 0;
  const handle = mountDiagramCard(
    host as unknown as HTMLElement,
    { kind: 'mermaid', source: 'embed', title: 'Flow', path: './flow.mmd' },
    'sequenceDiagram\nA->>B: Hi',
    {
      onEditSource: () => {
        edited += 1;
      },
    }
  );

  const findButtons = (node: any): any[] => {
    const out: any[] = [];
    if (node.tagName === 'BUTTON') out.push(node);
    for (const c of node.children ?? []) out.push(...findButtons(c));
    return out;
  };

  const buttons = findButtons(host);
  const labels = buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent);
  assert.ok(!labels.includes('Edit Source'));
  assert.equal(edited, 0);
  handle.destroy();
});

test('renderBlockHtml renders YAML frontmatter without heading row and escapes XSS', () => {
  const html = renderBlockHtml({
    id: 'block-1-6',
    type: 'frontmatter',
    startLine: 1,
    endLine: 6,
    raw: '---\ntitle: "<script>alert(1)</script>"\ntags: [auth, v2]\nowners:\n  - alice\n  - bob\n---',
    value: 'title: "<script>alert(1)</script>"\ntags: [auth, v2]\nowners:\n  - alice\n  - bob',
  });

  assert.ok(html.includes('<div class="spec-frontmatter">'));
  assert.ok(!html.includes('YAML Front Matter'));
  assert.ok(!html.includes('spec-frontmatter-summary'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.match(html, /<span class="spec-frontmatter-tag" data-tone="[0-5]">auth<\/span>/);
  assert.match(html, /<span class="spec-frontmatter-tag" data-tone="[0-5]">bob<\/span>/);
});

test('parseYamlFrontmatter distinguishes pure key-value pairs from nested or non-pair YAML', () => {
  const pure = parseYamlFrontmatter('status: Approved\nowner: Alice\ntags: [api, v2]');
  assert.equal(pure.isPurePairs, true);
  assert.equal(pure.entries.length, 3);

  const nested = parseYamlFrontmatter('title: Spec\nmeta:\n  team: Core\n  tier: 1');
  assert.equal(nested.isPurePairs, false);

  const bareList = parseYamlFrontmatter('- item one\n- item two');
  assert.equal(bareList.isPurePairs, false);
});

test('iconSvg supports pin, undo, redo, fit-width, and folder collapse-all icons', () => {
  for (const name of ['pin', 'undo', 'redo', 'fit-width', 'chevrons-down-up', 'chevrons-up-down'] as const) {
    const svg = iconSvg(name, 14);
    assert.ok(svg.startsWith('<svg '));
    assert.ok(svg.includes('aria-hidden="true"'));
  }
});

test('moving a section or table row and moving it back produces zero diff', () => {
  const md = [
    '# Title',
    '',
    '## Section A',
    '',
    'Body A',
    '',
    '## Section B',
    '',
    '| Key | Val |',
    '| --- | --- |',
    '| R1 | One |',
    '| R2 | Two |',
    '',
  ].join('\n');

  const b1 = parseSpecBlocks(md);
  const secAIdx = b1.findIndex((b) => b.type === 'heading' && b.raw.includes('Section A'));
  const secARange = getSectionLineRange(b1, secAIdx);
  const secATargets = getSectionMoveTargets(b1, secAIdx);
  assert.ok(secATargets.downAfterLine !== null);

  const movedSec = moveBlockLines(md, secARange.startLine, secARange.endLine, secATargets.downAfterLine!);
  assert.ok(computeSpecDiff(md, movedSec).length > 0);

  const b2 = parseSpecBlocks(movedSec);
  const secAIdx2 = b2.findIndex((b) => b.type === 'heading' && b.raw.includes('Section A'));
  const secARange2 = getSectionLineRange(b2, secAIdx2);
  const secATargets2 = getSectionMoveTargets(b2, secAIdx2);
  assert.ok(secATargets2.upAfterLine !== null);

  const movedSecBack = moveBlockLines(movedSec, secARange2.startLine, secARange2.endLine, secATargets2.upAfterLine!);
  assert.equal(movedSecBack, md);
  assert.equal(computeSpecDiff(md, movedSecBack).length, 0);
});

test('front matter tags get a stable colour and status values a lozenge tone', () => {
  assert.equal(tagTone('tables'), tagTone('TABLES'));
  assert.ok(tagTone('x') >= 0 && tagTone('x') < 6);
  assert.equal(statusTone('Approved'), 'done');
  assert.equal(statusTone('In Review'), 'active');
  assert.equal(statusTone('Blocked'), 'blocked');
  assert.equal(statusTone('On hold'), 'waiting');
  assert.equal(statusTone('Draft'), 'waiting');
  assert.equal(statusTone('Abandoned'), 'neutral');
  const html = renderBlockHtml({
    id: 'fm',
    type: 'frontmatter',
    startLine: 1,
    endLine: 3,
    raw: '---\nstatus: In Review\n---',
    value: 'status: In Review',
  });
  assert.ok(html.includes('<span class="spec-frontmatter-status" data-status="active">In Review</span>'));
});

test('applyRootTheme sets the reading and code fonts on the root and <html> (Inter and OpenMono by default)', () => {
  const attrs = (): { map: Record<string, string>; setAttribute(k: string, v: string): void } => ({
    map: {},
    setAttribute(k, v) {
      this.map[k] = v;
    },
  });
  const html = attrs();
  const root = { ...attrs(), ownerDocument: { documentElement: html } };
  applyRootTheme(root as unknown as HTMLElement, { fontSize: 'medium' }, 'light');
  assert.equal(root.map['data-font'], 'inter');
  assert.equal(html.map['data-font'], 'inter');
  assert.equal(root.map['data-code-font'], 'open-mono');
  assert.equal(html.map['data-code-font'], 'open-mono');

  applyRootTheme(root as unknown as HTMLElement, { fontSize: 'medium', fontFamily: 'vscode', codeFontFamily: 'jetbrains' }, 'dark');
  assert.equal(root.map['data-font'], 'vscode');
  assert.equal(html.map['data-font'], 'vscode');
  assert.equal(root.map['data-code-font'], 'jetbrains');
  assert.equal(html.map['data-code-font'], 'jetbrains');

  applyRootTheme(root as unknown as HTMLElement, { fontSize: 'medium', codeFontFamily: 'vscode' }, 'light');
  assert.equal(root.map['data-font'], 'inter');
  assert.equal(root.map['data-code-font'], 'vscode');
  assert.equal(html.map['data-code-font'], 'vscode');

  applyRootTheme(root as unknown as HTMLElement, { fontSize: 'medium', fontFamily: 'geist' }, 'light');
  assert.equal(root.map['data-font'], 'geist');
  assert.equal(html.map['data-font'], 'geist');
});

test('review and diff focus modes mute markdown decoration tokens while keeping diff and citation highlights vivid', () => {
  const reviewCss = readFileSync(new URL('../src/styles/review-mode.css', import.meta.url), 'utf8');
  const appTs = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');

  assert.match(reviewCss, /:is\(\.sb-review-mode,\s*\.sb-diff-focus-mode\)\s+\.sb-doc-markdown\s*\{/);
  for (const token of [
    '--sb-heading-hue:',
    '--sb-h1:',
    '--sb-link:',
    '--sb-alert-note:',
    '--sb-syn-keyword:',
    '--sb-tone-0:',
    '--sb-gh-given:',
    '--sb-comment-hi:',
  ]) {
    assert.ok(reviewCss.includes(token), `expected ${token} override in review-mode.css`);
  }
  assert.doesNotMatch(reviewCss, /:is\(\.sb-review-mode,\s*\.sb-diff-focus-mode\)\s+\.sb-doc-markdown[\s\S]*?\b--sb-(?:add|remove|warning|accent):/);
  assert.match(reviewCss, /\.sb-block\.sb-diff-block\s*\{[\s\S]*--sb-comment-hi:\s*#f59e0b/);
  assert.match(appTs, /docEl\.classList\.toggle\('sb-doc-markdown',\s*isMarkdownDoc\)/);
  assert.match(appTs, /rootEl\.classList\.toggle\('sb-diff-focus-mode',\s*isMarkdownDoc && diffEntries\.length > 0\)/);
});

test('citation mode clips expanded tray text, frames tab and sidebar, and toggles nav button label', () => {
  const reviewCss = readFileSync(new URL('../src/styles/review-mode.css', import.meta.url), 'utf8');
  const reviewModeTs = readFileSync(new URL('../src/ui/reviewMode.ts', import.meta.url), 'utf8');
  const fbViewTs = readFileSync(new URL('../src/ui/fileBrowserView.ts', import.meta.url), 'utf8');
  const reviewTrayTs = readFileSync(new URL('../src/ui/reviewTray.ts', import.meta.url), 'utf8');
  const fbTs = readFileSync(new URL('../src/ui/fileBrowser.ts', import.meta.url), 'utf8');

  assert.match(reviewCss, /\.sb-review-tray\s*\{[\s\S]*overflow:\s*hidden;/);
  assert.match(reviewCss, /\.sb-review-copied-text\s*\{[\s\S]*min-height:\s*0;[\s\S]*overflow-y:\s*auto;/);
  assert.match(reviewCss, /\.sb-root\.sb-review-mode:not\(\.sb-file-browser-view\)::after\s*\{[\s\S]*position:\s*fixed;[\s\S]*top:\s*var\(--sb-toolbar-height,\s*44px\);/);
  assert.match(reviewCss, /\.sb-root\.sb-file-browser-view\.sb-review-mode::after\s*\{[\s\S]*position:\s*fixed;/);
  assert.match(reviewCss, /\.sb-review-composer\s*\{[\s\S]*position:\s*absolute;/);
  assert.match(reviewCss, /\.sb-root\.sb-review-mode\s+\.sb-drawer\.open/);
  assert.match(fbViewTs, /rootEl\.classList\.toggle\('sb-review-mode',\s*active\)/);
  assert.match(reviewModeTs, /on \? 'Exit citing' : 'Cite to AI'/);
  assert.doesNotMatch(reviewTrayTs, /Send to Chat/);
  assert.match(reviewTrayTs, /'Add to Chat'/);
  assert.match(fbTs, /reviewAddBtnHtml\(n\.path,\s*true\)/);
  assert.match(fbTs, /p === path \|\| p\.startsWith\(prefix\)/);
  assert.match(reviewModeTs, /onAddFileNoteRequest\?\.\(\(path,\s*anchor\)/);
});

test('navbar hides undo/redo buttons and moves History + Settings submenu under 3-dots menu', () => {
  const appTs = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  const css = readAppCss();
  const toolbar = appToolbarHtml(false, false);

  assert.match(toolbar, /<div class="sb-history-group" id="sb-history-group"[^>]*hidden>/);
  assert.match(appTs, /historyGroupEl\.hidden\s*=\s*true/);
  assert.ok(toolbar.match(/id="sb-settings-btn"[^>]*>([\s\S]*?)<\/button>/)?.[1] === iconSvg('more', 16));
  assert.match(appTs, /id="sb-settings-pop"[\s\S]*id="sb-access-history-btn"[\s\S]*id="sb-settings-submenu-btn"[\s\S]*settingsMenuHtml\(/);
  assert.match(settingsMenuHtml(false, false, false), /id="sb-settings-submenu"/);
  const plainMenu = settingsMenuHtml(false, false, false);
  assert.doesNotMatch(plainMenu, /data-remote-tracker-opt|sb-remote-signout-btn/);
  const remoteMenu = settingsMenuHtml(true, true, true, true);
  assert.match(remoteMenu, /Backlog tracker[\s\S]*data-remote-tracker-opt="ado"[\s\S]*data-remote-tracker-opt="jira"[\s\S]*data-remote-tracker-opt="disabled"/);
  assert.match(remoteMenu, /id="sb-remote-account-row" hidden[\s\S]*id="sb-remote-signout-btn"[^>]*>Sign out<\/button>/);
  assert.match(css, /\.sb-settings-submenu/);
});

test('right panel scrollbar keeps one width, so hover does not move the content', () => {
  const css = readAppCss();
  assert.match(css, /\.sb-right-panel-pane\s*\{[^}]*scrollbar-width:\s*thin;/);
  assert.doesNotMatch(css, /\.sb-right-panel-pane[^{}]*\{[^}]*scrollbar-width:\s*none;/);
  assert.doesNotMatch(css, /\.sb-right-panel:(hover|focus-within) \.sb-right-panel-pane[^{}]*\{[^}]*width:/);
});

test('cross-block Delete arms non-text table/code targets and dirty restore preserves reviewInSync', () => {
  const appTs = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  const css = readAppCss();

  assert.match(css, /\.sb-block\.sb-block-delete-armed/);
  assert.match(css, /\.sb-delete-arm-pill/);
  assert.match(appTs, /Press Delete again to delete \$\{label\}/);
  assert.match(appTs, /armDeleteLabel/);
  assert.match(appTs, /dirtyRestore\.reviewInSync === true[\s\S]*?session\.lastReviewedText = dirtyRestore\.text;/);
});

test('fileBrowserView keeps settings.expandedDirs in sync across save and host broadcasts', () => {
  const fbViewTs = readFileSync(new URL('../src/ui/fileBrowserView.ts', import.meta.url), 'utf8');
  assert.match(fbViewTs, /saveExpandedDirs:\s*\(dirs\)\s*=>\s*\{[\s\S]*?settings\s*=\s*\{\s*\.\.\.settings,\s*expandedDirs:\s*dirs\s*\};[\s\S]*?host\.saveExpandedDirs\(dirs\);/);
  assert.match(fbViewTs, /host\.onExpandedDirsChanged\?\.\(\(dirs\)\s*=>\s*\{[\s\S]*?settings\s*=\s*\{\s*\.\.\.settings,\s*expandedDirs:\s*dirs\s*\};/);
});

test('hovering a table block shows its move and add gutter controls', () => {
  const css = readAppCss();
  assert.doesNotMatch(css, /\.sb-block\[data-block-type="table"\]:hover\s*>\s*\.sb-block-gutter\s*\{\s*opacity:\s*0/);
  assert.match(css, /\.sb-block\[data-block-type="table"\]:hover\s*>\s*\.sb-block-gutter[\s\S]*?opacity:\s*1;\s*pointer-events:\s*auto;/);
});

test('new-file diffs drop full green highlights while keeping left margin bars', () => {
  const appTs = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  const css = readAppCss();
  assert.match(appTs, /openFileWithCompareHead[\s\S]*?adapter\.git\.getLog\(nextPath,\s*\{\s*limit:\s*1\s*\}\)/);
  assert.match(appTs, /docEl\.classList\.toggle\(\s*'sb-diff-new-file',\s*isMarkdownDoc && Boolean\(session\.compareSession && session\.compareSession\.baseText === '' && diffEntries\.length > 0\)/);
  assert.match(css, /\.sb-diff-new-file \.sb-diff-add\s*\{[^}]*background:\s*transparent;/);
  assert.match(css, /\.sb-diff-new-file \.spec-code \.sb-diff-line\.is-add[\s\S]*?background:\s*transparent;/);
});

test('sidebar hides folder change dot when expanded and shows mtime pill at rest, swapping out on hover', () => {
  const css = readAppCss();
  assert.match(css, /\.sb-tree-dir\[aria-expanded="true"\] \.sb-tree-change\[data-kind="folder"\]\s*\{[^}]*display:\s*none;/);
  assert.match(css, /\.sb-tree-mtime\s*\{[^}]*display:\s*inline-flex;[^}]*border-radius:\s*var\(--radius-pill\);/);
  assert.match(css, /\.sb-tree-item:hover \.sb-tree-mtime[\s\S]*?display:\s*none;/);
  assert.doesNotMatch(css, /\.sb-tree-item:focus-within \.sb-tree-mtime/);
  assert.match(css, /\.sb-tree-hover-actions\s*\{[^}]*position:\s*absolute;[^}]*opacity:\s*0;[^}]*pointer-events:\s*none;/);
  assert.match(css, /\.sb-tree-item:hover \.sb-tree-hover-actions[\s\S]*?opacity:\s*1;[^}]*pointer-events:\s*auto;/);
  assert.doesNotMatch(css, /\.sb-tree-item:focus-within \.sb-tree-hover-actions/);
  assert.match(css, /\.sb-tree-item\.is-symlink:not\(\.active\)\s*\{[^}]*color:\s*var\(--sb-muted\);/);
  assert.match(css, /\.sb-tree-item\.is-symlink \.sb-tree-file-icon\s*\{/);
  assert.match(css, /\.sb-tree-symlink-icon\s*\{/);
  assert.match(css, /\.sb-fb-menu-sub\s*\{/);
});

test('narrow sidebar hides commit button label and discard button stays icon-only with accessible labels', () => {
  const css = readAppCss();
  const fbTs = readFileSync(new URL('../src/ui/fileBrowser.ts', import.meta.url), 'utf8');
  assert.match(css, /\.sb-fb-changes-bar\s*\{[^}]*container-type:\s*inline-size;/);
  assert.match(css, /@container\s*\(max-width:\s*220px\)\s*\{[\s\S]*?\.sb-fb-commit-push-btn\s*>\s*span\s*\{[^}]*display:\s*none;/);
  assert.match(fbTs, /sb-fb-commit-push-btn"[^>]*aria-label="Commit & Push"/);
  assert.match(fbTs, /sb-fb-discard-all-btn"[^>]*aria-label="Discard all uncommitted changes"[^>]*>\$\{iconSvg\('undo', 13\)\}<\/button>/);
});

test('hovering a file or folder highlights its owning vertical guide line at 1px width', () => {
  const css = readAppCss();
  assert.match(css, /\.sb-tree-dir:hover \+ \.sb-tree-children::before,\s*\.sb-tree-children:has\(> \.sb-tree-item:not\(\.sb-tree-dir\):hover\)::before\s*\{[^}]*width:\s*1px;[^}]*background:\s*var\(--sb-accent\);/);
  assert.match(css, /\.sb-tree-children:has\(> \.sb-tree-dir:hover\)::before\s*\{[^}]*width:\s*1px;/);
  assert.match(css, /\.sb-tree-dir:has\(\+ \.sb-tree-children > \.sb-tree-item:hover\) \.sb-tree-folder-icon/);
});

test('fileBrowserView skips redundant render when expandedDirs echo matches current state', () => {
  const fbViewTs = readFileSync(new URL('../src/ui/fileBrowserView.ts', import.meta.url), 'utf8');
  assert.match(fbViewTs, /if\s*\(browser\.setExpandedDirs\(dirs\)\)\s*\{\s*browser\.render\(\);/);
});

test('selected sidebar file uses medium label without underline', () => {
  const css = readAppCss();
  const match = css.match(/\.sb-tree-item\.active \.sb-tree-item-label\s*\{([^}]*)\}/);
  assert.ok(match, 'Expected .sb-tree-item.active .sb-tree-item-label rule');
  assert.match(match[1], /font-weight:\s*700;/);
  assert.doesNotMatch(match[1], /text-decoration:\s*underline/);
});

test('drill-down breadcrumb bar prevents top scroll bleed and tightens wrapped line spacing', () => {
  const css = readAppCss();
  assert.match(css, /\.sb-tree:has\(\.sb-fb-drill-bar\)\s*\{\s*padding-top:\s*0;\s*\}/);
  assert.match(css, /\.sb-fb-drill-crumbs\s*\{[^}]*row-gap:\s*0;[^}]*line-height:\s*var\(--leading-snug\);/);
});

test('sidebar menu shows single-line icon/check, uses end ellipsis in single-line mode, and shortens workspace labels', () => {
  const css = readAppCss();
  const fbTs = readFileSync(new URL('../src/ui/fileBrowser.ts', import.meta.url), 'utf8');
  assert.match(fbTs, /sb-fb-refresh"[^>]*>\$\{iconSvg\('reopen', 14\)\}<span>Refresh<\/span>/);
  assert.match(fbTs, /sb-fb-names-toggle"[^>]*>\$\{iconSvg\('minus', 14\)\}<span>Single-line<\/span><span class="sb-fb-more-check"/);
  assert.match(fbTs, /sb-fb-add-workspace-folder"[^>]*>\$\{iconSvg\('folder-plus', 14\)\}<span>Add folder<\/span>/);
  assert.match(fbTs, /sb-fb-remove-workspace-folder"[^>]*>\$\{iconSvg\('folder-minus', 14\)\}<span>Remove folder<\/span>/);
  assert.doesNotMatch(fbTs, /sb-fb-search-toggle/);
  assert.doesNotMatch(fbTs, /sb-fb-focus-current/);
  assert.match(fbTs, /iconSvg\(canRestore \? 'expand-all' : 'collapse-all', 14\)/);
  assert.match(fbTs, /sb-fb-drill-home-label/);
  assert.match(css, /\.sb-tree-wrap\.is-single-line \.sb-label-head,\s*\.sb-fb-split-pane\.is-single-line \.sb-label-head\s*\{[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/);
  assert.match(css, /\.sb-tree-wrap:hover \.sb-tree-children::before,\s*\.sb-fb-split-pane:hover \.sb-tree-children::before\s*\{\s*opacity:\s*1;\s*\}/);
  assert.doesNotMatch(css, /\.sb-tree-dir:is\(\.is-active-parent, \.is-active-ancestor\) \+ \.sb-tree-children::before\s*\{\s*opacity:\s*1;\s*\}/);
  assert.match(css, /\.sb-fb-more-item\[aria-checked="true"\] \.sb-fb-more-check\s*\{\s*opacity:\s*1;\s*\}/);
  assert.match(fbTs, /splitPaneEl\.classList\.toggle\('is-single-line', on\)/);
  assert.match(css, /\.sb-fb-spec-tree \.sb-label-head,\s*\.sb-tree-wrap\.is-single-line/, 'spec rows always have one line');
  assert.match(fbTs, /syncMiddleTruncation\(splitTreeEl\)/);
  assert.match(css, /\.sb-fb-split-pane:hover \.sb-tree-scrollbar-thumb/);
  assert.match(fbTs, /SPLIT_WHEEL_SCALE\s*=\s*0\.45/);
});

test('hovering a folder or its files does not tint the expanded folder contents background', () => {
  const css = readAppCss();
  assert.doesNotMatch(css, /\.sb-tree-dir:hover \+ \.sb-tree-children\s*[,{]/);
  assert.doesNotMatch(css, /\.sb-tree-children:has\([^)]*:hover\)\s*\{[^}]*background:/);
});

test('table gutter stays inside doc left padding, remains reachable in edit mode, and view table menu swaps column move/align for table select/move', () => {
  const css = readAppCss();
  const appTs = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');

  assert.match(
    css,
    /\.sb-block\[data-block-type="table"\]\s*>\s*\.sb-block-gutter\s*\{[\s\S]*?left:\s*calc\(-1 \* var\(--sb-gutter-width\)\);/
  );
  assert.doesNotMatch(css, /\.sb-block\[data-block-type="table"\]\s*>\s*\.sb-block-gutter\s*\{[^}]*left:\s*-46px/);
  assert.match(css, /\.sb-block\[data-block-type="table"\]\.sb-editing:hover\s*>\s*\.sb-block-gutter/);

  assert.doesNotMatch(appTs, /data-menu-act="col-move-left"/);
  assert.doesNotMatch(appTs, /data-menu-act="col-move-right"/);
  assert.doesNotMatch(appTs, /data-menu-act="col-align"/);
  assert.match(appTs, /data-menu-act="table-select"/);
  assert.match(appTs, /data-menu-act="table-move-up"/);
  assert.match(appTs, /data-menu-act="table-move-down"/);
});






test('pickCrumbTail keeps the whole path when it fits and otherwise the longest tail that fits', async () => {
  const { pickCrumbTail } = await import('../src/ui/fileBrowserChrome.ts');
  assert.equal(pickCrumbTail(6, () => true), null);
  assert.equal(pickCrumbTail(6, (t) => t !== null && t <= 3), 3);
  assert.equal(pickCrumbTail(6, () => false), 1);
});

test('navbar uses Cite to AI label, address bar reveals copy button on hover, and bottom sheet enhances wireframe and Gherkin blocks', () => {
  const appTs = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  const reviewModeTs = readFileSync(new URL('../src/ui/reviewMode.ts', import.meta.url), 'utf8');
  const navCss = readFileSync(new URL('../src/styles/bookmarks-nav.css', import.meta.url), 'utf8');

  assert.match(appToolbarHtml(false, false), /id="sb-review-btn"[\s\S]*?<span>Cite to AI<\/span>/);
  assert.match(reviewModeTs, /on \? 'Exit citing' : 'Cite to AI'/);
  assert.match(navCss, /\.sb-addr-hint-slot\s*\{[\s\S]*?display:\s*inline-grid;/);
  assert.match(navCss, /\.sb-addr-field:hover\s+\.sb-addr-copy:not\(\[hidden\]\)/);
  assert.match(appTs, /afterRender:\s*\(bodyEl,\s*markdown,\s*targetPath\)\s*=>\s*\{[\s\S]*?enhancePreviewCodeBlocks\(bodyEl,\s*markdown,\s*targetPath\);/);
  assert.match(appTs, /function enhancePreviewCodeBlocks[\s\S]*?isGherkinBlock[\s\S]*?isWireframeCodeBlock/);
});

test('browsing history rows left-align with flex-direction row and navbar pills move into top-down toast stack', () => {
  const historyCss = readFileSync(new URL('../src/styles/access-history.css', import.meta.url), 'utf8');
  const specCss = readAppCss();
  const appTs = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');

  assert.match(historyCss, /\.sb-history-page \.sb-history-row\s*\{[\s\S]*?flex-direction:\s*row;/);
  assert.match(appTs, /class="sb-toast-stack" id="sb-toast-stack"[\s\S]*?id="sb-file-activity"[\s\S]*?id="sb-readonly-badge"[\s\S]*?id="sb-save-status"/);
  assert.match(specCss, /\.sb-toast-stack\s*\{[\s\S]*?position:\s*fixed;/);
  assert.match(specCss, /@keyframes sbToastSlideDown/);
  const saveStatusIdx = specCss.indexOf('.sb-toast-pill.sb-save-status');
  const toastHideIdx = specCss.indexOf('.sb-toast-pill[hidden],\n.sb-toast-pill:empty');
  assert.ok(saveStatusIdx !== -1 && toastHideIdx > saveStatusIdx, 'toast pill [hidden]/:empty rule must follow .sb-toast-pill.sb-save-status');
});

