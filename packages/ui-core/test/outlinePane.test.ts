import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OUTLINE_MIN_HEIGHT,
  clampOutlineHeight,
  createOutlinePane,
  defaultOutlineHeight,
  outlineListHtml,
} from '../src/ui/outlinePane.ts';
import { extractHeadingsUpToH3 } from '../src/ui/fileBrowser.ts';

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

test('outline without headings shows the empty message', () => {
  assert.match(outlineListHtml([]), /No headings in this file\./);
});

test('outline height: a quarter of the viewport by default, 60px minimum, tree keeps 140px', () => {
  assert.equal(defaultOutlineHeight(600, 800), 200);
  assert.equal(clampOutlineHeight(10, 600), OUTLINE_MIN_HEIGHT);
  assert.equal(clampOutlineHeight(900, 600), 460);
  // tiny panel: the minimum wins over the tree's room
  assert.equal(clampOutlineHeight(300, 150), OUTLINE_MIN_HEIGHT);
});

type Handler = (e: unknown) => void;
class Stub {
  children = new Map<string, Stub>();
  listeners = new Map<string, Handler[]>();
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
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
  pane.layout(600);
  assert.equal(el.style.height, '150px');
  head.fire('click');
  assert.deepEqual(saved.at(-1), { open: false, height: undefined });
  assert.equal(el.style.height, '');
  assert.equal(el.querySelector('.sb-fb-outline-body').hidden, true);
  head.fire('click');
  assert.equal(el.querySelector('.sb-fb-outline-body').hidden, false);
  bar.fire('keydown', { key: 'ArrowUp', preventDefault() {} });
  assert.deepEqual(saved.at(-1), { open: true, height: 166 });
  assert.equal(el.style.height, '166px');
  // restoring saved settings
  pane.setState({ open: false, height: 300 });
  assert.equal(head.attrs.get('aria-expanded'), 'false');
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
  pane.layout(600);
  const saveCountBefore = saved.length;

  pane.setFile('empty.md', [], '');
  assert.equal(head.attrs.get('aria-expanded'), 'false');
  assert.equal(body.hidden, true);
  assert.equal(el.style.height, '');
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
  assert.equal(el.style.height, '220px');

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

