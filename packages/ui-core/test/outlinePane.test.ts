import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OUTLINE_MIN_HEIGHT,
  clampOutlineHeight,
  createOutlinePane,
  extractHeadingsUpToH3,
  outlineListHtml,
} from '../src/ui/outlinePane.ts';

test('outline lists H1-H3 from the left edge, 12px per level', () => {
  const headings = extractHeadingsUpToH3('# One\n\n## Two\n\n### Three\n\n#### Four\n');
  assert.deepEqual(headings.map((h) => h.depth), [1, 2, 3]);
  const html = outlineListHtml(headings, 'two');
  assert.match(html, /data-outline-slug="one"[^>]*padding-left:8px/);
  assert.match(html, /data-outline-slug="two"[^>]*padding-left:20px/);
  assert.match(html, /data-outline-slug="three"[^>]*padding-left:32px/);
  assert.match(html, /is-active" data-outline-slug="two" aria-current="location"/);
  assert.doesNotMatch(html, /sb-fb-outline-level/);
  assert.doesNotMatch(html, /Four/);
  const css = readFileSync(new URL('../src/styles/spec-browser.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.sb-fb-outline-level\b/);
  assert.doesNotMatch(css, /\.sb-fb-outline-item\[data-depth="3"\]\s*\{/);
  const activeRule = css.match(/\.sb-fb-outline-item\.is-active\s*\{([^}]*)\}/);
  assert.ok(activeRule, 'Expected .sb-fb-outline-item.is-active rule');
  assert.match(activeRule[1], /font-weight:\s*700;/);
  assert.doesNotMatch(activeRule[1], /background:/);
});

test('outline skips YAML frontmatter and fenced code blocks', () => {
  const md = [
    '---',
    'title: # Not a heading',
    '---',
    '# Real',
    '```md',
    '## Inside fence',
    '```',
    '~~~',
    '### Inside tilde',
    '~~~',
    '## Also Real ##',
  ].join('\n');
  assert.deepEqual(
    extractHeadingsUpToH3(md).map((h) => ({ depth: h.depth, text: h.text })),
    [
      { depth: 1, text: 'Real' },
      { depth: 2, text: 'Also Real' },
    ]
  );
});

test('outline height: 60px minimum, the file details below keep 140px', () => {
  assert.equal(clampOutlineHeight(10, 600), OUTLINE_MIN_HEIGHT);
  assert.equal(clampOutlineHeight(900, 600), 460);
  // tiny panel: the minimum wins over the room below
  assert.equal(clampOutlineHeight(300, 150), OUTLINE_MIN_HEIGHT);
  // height of the panel unknown: only the minimum applies
  assert.equal(clampOutlineHeight(300, 0), 300);
  const css = readFileSync(new URL('../src/styles/spec-browser.css', import.meta.url), 'utf8');
  assert.match(css, /\.sb-fb-outline\s*\{[^}]*max-height:\s*max\(60px,\s*min\(var\(--sb-outline-height\),\s*calc\(100% - 140px\)\)\)/);
});

type Handler = (e: unknown) => void;
class Stub {
  children = new Map<string, Stub>();
  listeners = new Map<string, Handler[]>();
  attrs = new Map<string, string>();
  style = {
    vars: new Map<string, string>(),
    setProperty(k: string, v: string) {
      this.vars.set(k, v);
    },
  };
  /** Height of the panel tab around the section, and of the section itself. */
  parentElement = { clientHeight: 600 };
  height = 100;
  scrollTop = 0;
  getBoundingClientRect() {
    return { height: this.height };
  }
  classes = new Set<string>();
  hidden = false;
  innerHTML = '';
  textContent = '';
  title = '';
  classList = {
    toggle: (c: string, on?: boolean) => ((on ?? !this.classes.has(c)) ? this.classes.add(c) : this.classes.delete(c)),
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
  };
  set className(v: string) {
    this.classes = new Set(v.split(' '));
  }
  addEventListener(t: string, fn: Handler) {
    this.listeners.set(t, [...(this.listeners.get(t) ?? []), fn]);
  }
  removeEventListener() {}
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  querySelector(sel: string) {
    if (!this.children.has(sel)) this.children.set(sel, new Stub());
    return this.children.get(sel)!;
  }
  querySelectorAll() {
    return [];
  }
  fire(t: string, e: unknown = {}) {
    (this.listeners.get(t) ?? []).forEach((fn) => fn(e));
  }
}

test('collapsing and resizing the outline saves state', () => {
  const saved: unknown[] = [];
  const doc = { createElement: () => new Stub() } as unknown as Document;
  const pane = createOutlinePane(doc, { open: () => {}, save: (s) => saved.push(s) });
  const el = pane.el as unknown as Stub;
  const head = el.querySelector('.sb-fb-outline-head');
  const bar = el.querySelector('.sb-fb-outline-bar');
  head.fire('click');
  assert.deepEqual(saved.at(-1), { open: false, height: undefined });
  assert.equal(el.querySelector('.sb-fb-outline-body').hidden, true);
  assert.equal(bar.hidden, true);
  head.fire('click');
  assert.equal(el.querySelector('.sb-fb-outline-body').hidden, false);
  // the bar is at the bottom edge: down grows the section
  bar.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  assert.deepEqual(saved.at(-1), { open: true, height: 116 });
  assert.equal(el.style.vars.get('--sb-outline-height'), '116px');
  // dragging past the panel keeps 140px for the details below
  bar.fire('pointerdown', { button: 0, clientY: 0, pointerId: 1, preventDefault() {} });
  bar.fire('pointermove', { clientY: 900 });
  bar.fire('pointerup', {});
  assert.deepEqual(saved.at(-1), { open: true, height: 460 });
  // restoring saved settings
  pane.setState({ open: false, height: 300 });
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  assert.equal(el.style.vars.get('--sb-outline-height'), '300px');
});

test('outline section is hidden without headings and follows the open file', () => {
  const opened: string[] = [];
  const doc = { createElement: () => new Stub() } as unknown as Document;
  const pane = createOutlinePane(doc, { open: (slug) => opened.push(slug), save: () => {} });
  const el = pane.el as unknown as Stub;
  const body = el.querySelector('.sb-fb-outline-body');
  assert.equal(el.hidden, true);
  pane.setFile('a.md', extractHeadingsUpToH3('# One\n\n## Two\n'), 'a.md');
  assert.equal(el.hidden, false);
  assert.equal(el.querySelector('.sb-fb-outline-file').textContent, 'a.md');
  body.fire('click', { target: { closest: () => ({ dataset: { outlineSlug: 'two' } }) } });
  assert.deepEqual(opened, ['two']);
  pane.setActive('two');
  // a rebuilt panel keeps the highlight and the list's scroll position
  body.scrollTop = 40;
  body.fire('scroll');
  body.scrollTop = 0;
  pane.setFile('a.md', extractHeadingsUpToH3('# One\n\n## Two\n'), 'a.md');
  assert.match(body.innerHTML, /is-active" data-outline-slug="two"/);
  assert.equal(body.scrollTop, 40);
  pane.setFile('b.md', extractHeadingsUpToH3('# Other\n\n## More\n'), 'b.md');
  assert.equal(body.scrollTop, 0);
  assert.doesNotMatch(body.innerHTML, /data-outline-slug="two"/);
  pane.setFile('image.png', [], 'image.png');
  assert.equal(el.hidden, true);
});

test('the outline is mounted above the file details in the right panel, not in the file list', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const app = read('../src/ui/app.ts');
  const mount = app.indexOf('outlineHost.appendChild(outlinePane.el)');
  assert.ok(mount > 0 && mount < app.indexOf('outlineHost.appendChild(infoCard)'));
  assert.match(app, /outlinePane\.setActive\(currentOutlineSlug\)/);
  for (const file of ['../src/ui/fileBrowser.ts', '../src/ui/fileBrowserView.ts']) {
    assert.doesNotMatch(read(file), /outline/i, file);
  }
});

test('file tree has no heading rows any more', () => {
  const src = readFileSync(new URL('../src/ui/fileBrowser.ts', import.meta.url), 'utf8');
  for (const gone of ['sb-tree-heading', 'expandedHeadingFiles', 'treeHeadingPadding', 'data-open-heading']) {
    assert.ok(!src.includes(gone), gone);
  }
});

test('outline auto-collapses on files with 0 or 1 heading without overwriting saved open state', () => {
  const saved: Array<{ open: boolean; height?: number }> = [];
  const doc = { createElement: () => new Stub() } as unknown as Document;
  const pane = createOutlinePane(doc, { open: () => {}, save: (s) => saved.push(s) });
  const el = pane.el as unknown as Stub;
  const head = el.querySelector('.sb-fb-outline-head');
  const body = el.querySelector('.sb-fb-outline-body');

  pane.setState({ open: true, height: 220 });
  const saveCountBefore = saved.length;

  pane.setFile('empty.md', [], '');
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  assert.equal(body.hidden, true);
  assert.equal(el.hidden, true);
  assert.equal(saved.length, saveCountBefore);

  pane.setFile('one.md', [{ depth: 1, text: 'Only Heading', slug: 'only-heading' }], '');
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  assert.equal(body.hidden, true);
  assert.equal(saved.length, saveCountBefore);

  // User can still expand a single-heading file temporarily for that file
  head.fire('click');
  assert.equal(head.attrs.get('aria-expanded'), 'true');
  assert.equal(body.hidden, false);

  // Moving to a 2+ heading file restores preferred open state and height
  pane.setFile('two.md', [
    { depth: 1, text: 'First', slug: 'first' },
    { depth: 2, text: 'Second', slug: 'second' },
  ], '');
  assert.equal(head.attrs.get('aria-expanded'), 'true');
  assert.equal(body.hidden, false);
  assert.equal(el.style.vars.get('--sb-outline-height'), '220px');

  // If user prefers collapsed, 2+ heading file stays collapsed too
  head.fire('click');
  assert.equal(saved.at(-1)?.open, false);
  pane.setFile('one.md', [{ depth: 1, text: 'Only Heading', slug: 'only-heading' }], '');
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  pane.setFile('two.md', [
    { depth: 1, text: 'First', slug: 'first' },
    { depth: 2, text: 'Second', slug: 'second' },
  ], '');
  assert.equal(head.attrs.get('aria-expanded'), 'false');

  // Expanding a 1-heading file temporarily and then collapsing it keeps the next 2+ heading file collapsed
  pane.setState({ open: true });
  pane.setFile('single.md', [{ depth: 1, text: 'Only', slug: 'only' }], 'single.md');
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  head.fire('click'); // temporary expand
  assert.equal(head.attrs.get('aria-expanded'), 'true');
  head.fire('click'); // explicit collapse
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  assert.equal(saved.at(-1)?.open, false);
  pane.setFile('next.md', [
    { depth: 1, text: 'First', slug: 'first' },
    { depth: 2, text: 'Second', slug: 'second' },
  ], 'next.md');
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  assert.equal(body.hidden, true);
});

