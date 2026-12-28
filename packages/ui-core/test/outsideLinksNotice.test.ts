import test from 'node:test';
import assert from 'node:assert/strict';
import type { OutsideLink } from '../src/specLinks.ts';
import { createOutsideNotice } from '../src/ui/outsideLinksNotice.ts';

/** A press on a button of the notice, which is found by its `data-` attribute. */
function button(attribute: string, value: string, items: { hidden: boolean }[] = []) {
  const attrs: Record<string, string> = { [attribute]: value };
  const found = {
    attrs,
    textContent: '',
    removed: false,
    remove: () => void (found.removed = true),
    hasAttribute: (name: string) => name in attrs,
    getAttribute: (name: string) => attrs[name] ?? null,
    setAttribute: (name: string, next: string) => void (attrs[name] = next),
    removeAttribute: (name: string) => void delete attrs[name],
    closest: (): unknown => ({ querySelectorAll: () => items }),
  };
  return found;
}

/** The page and the notice element in it: enough to draw the HTML and to press a button. */
function page() {
  let onClick: (event: unknown) => void = () => undefined;
  let notice: object | null = null;
  const section = {
    innerHTML: '',
    parentElement: null as unknown,
    setAttribute: () => undefined,
    addEventListener: (_type: string, fn: (event: unknown) => void) => void (onClick = fn),
    error: { textContent: '', hidden: true },
    querySelector: (selector: string): unknown => (selector === '.sb-bp-outside-error' ? section.error : null),
    querySelectorAll: () => [],
    contains: () => false,
    remove: () => void (notice = null),
  };
  const docEl = {
    ownerDocument: { createElement: () => section, activeElement: null },
    querySelector: (selector: string) => (selector === '.sb-bp-outside' ? notice : null),
    prepend: (el: object) => {
      notice = el;
      section.parentElement = docEl;
    },
  };
  const press = (target: ReturnType<typeof button>) => {
    onClick({ target: { closest: () => target }, stopPropagation: () => undefined });
    return target;
  };
  return { docEl: docEl as unknown as HTMLElement, section, press, shown: () => notice !== null };
}

function setUp(allow?: (links: string[]) => Promise<void>) {
  const dom = page();
  const copied: unknown[][] = [];
  let opened = 0;
  const notice = createOutsideNotice({ copyPath: (...args: unknown[]) => void copied.push(args), openFolders: () => void opened++, allow });
  const render = (links: OutsideLink[], multiRoot = false) => {
    notice.render(dom.docEl, links, multiRoot);
    return dom.section.innerHTML;
  };
  return { ...dom, render, copied, opened: () => opened };
}

const out = (link: string, real: string, extra: Partial<OutsideLink> = {}): OutsideLink => ({
  link, real, target: real, isFile: false, files: [`${link}/a.md`], ...extra,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => out(`l${i}`, `/s/f${i}`));
const count = (html: string, part: string) => html.split(part).length - 1;

test('the heading counts the links, and the note about choices is only for one folder', () => {
  const { render, shown } = setUp();
  assert.match(render([out('a', '/s/a')]), /1 linked folder is not on the board because it is outside/);
  assert.match(render([out('a', '/s/a')]), /set your Spec folders choices again/);
  const two = render(many(2), true);
  assert.match(two, /2 linked folders are not on the board because they are outside/);
  assert.doesNotMatch(two, /choices again/);
  assert.equal(shown(), true);
  render([]);
  assert.equal(shown(), false, 'no links, no notice');
});

test('paths are escaped, in the text and in the button name', () => {
  const evil = '"><img src=x onerror=1>';
  const html = setUp().render([out(`link${evil}`, `/real${evil}`)]);
  assert.equal(html.includes('<img'), false);
  assert.match(html, /&lt;img/);
});

test('five rows show at first, and Show all stays after another draw', () => {
  const { render, press } = setUp();
  const html = render(many(7));
  assert.equal(count(html, '<tr hidden>'), 2);
  assert.match(html, /Show all \(7\)/);
  assert.equal(press(button('data-sb-all', '')).removed, true);
  const after = render(many(8));
  assert.equal(count(after, '<tr hidden>'), 0);
  assert.doesNotMatch(after, /Show all/);
});

test('"and N more" opens and closes the links of a row, and the row stays open after another draw', () => {
  const { render, press } = setUp();
  const links = (n: number) => Array.from({ length: n }, (_, i) => out(`l${i}`, '/s/same'));
  const html = render(links(5));
  assert.equal(count(html, '<li hidden>'), 3);
  assert.match(html, /aria-expanded="false">and 3 more</);

  const items = links(5).map((_, i) => ({ hidden: i >= 2 }));
  const more = press(button('data-sb-more', '0', items));
  assert.equal(more.attrs['aria-expanded'], 'true');
  assert.equal(more.textContent, 'show fewer');
  assert.equal(items.some((item) => item.hidden), false);
  assert.equal(count(render(links(6)), '<li hidden>'), 0);

  press(more);
  assert.equal(more.textContent, 'and 4 more');
  assert.equal(items.filter((item) => item.hidden).length, 3);
});

test('Copy path gives the folder of the group, with no label, and the link opens Spec folders', () => {
  const { render, press, copied, opened } = setUp();
  render([out('a', '/repo/p/a', { top: '/repo' }), out('b', '/repo/p/b', { top: '/repo' })]);
  press(button('data-sb-copy', '0'));
  assert.deepEqual(copied, [['/repo/p']]);
  press(button('data-sb-folders', ''));
  assert.equal(opened(), 1);
});

test('Allow shows only where the host can, and allows the links of that row', async () => {
  assert.doesNotMatch(setUp().render([out('a', '/s/a')]), /data-sb-allow|<strong>Allow/);

  const allowed: string[][] = [];
  const { render, press } = setUp(async (links) => void allowed.push(links));
  const html = render([out('a', '/repo/p/a', { top: '/repo' }), out('b', '/repo/p/b', { top: '/repo' }), out('z', '/s/z')]);
  assert.equal(count(html, 'data-sb-allow='), 2);
  const allow = press(button('data-sb-allow', '0'));
  press(allow);
  assert.deepEqual(allowed, [['a', 'b']], 'a second press does nothing while it runs');
  assert.equal(allow.attrs['aria-disabled'], 'true');
});

test('a refused Allow shows its reason in place, and can be pressed again', async () => {
  const { render, press, section } = setUp(async () => Promise.reject(new Error('Too wide')));
  render([out('a', '/s/a')]);
  const allow = press(button('data-sb-allow', '0'));
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(section.error, { textContent: 'Too wide', hidden: false });
  assert.equal(allow.attrs['aria-disabled'], undefined);
});
