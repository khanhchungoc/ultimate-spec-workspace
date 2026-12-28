import test from 'node:test';
import assert from 'node:assert/strict';
import { mountSpecLinkNote, type SpecLinkNote } from '../src/ui/specLinkNote.ts';

interface Fake {
  textContent: string;
  hidden: boolean;
  className: string;
  type: string;
  attrs: Record<string, string>;
  children: Fake[];
  click(): void;
  ownerDocument: { createElement(): Fake };
  append(...all: Fake[]): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  addEventListener(type: string, fn: () => void): void;
}

function node(): Fake {
  const made: Fake = {
    textContent: '', hidden: false, className: '', type: '', attrs: {},
    children: [],
    click: () => {},
    ownerDocument: { createElement: () => node() },
    append: (...all) => void made.children.push(...all),
    setAttribute: (name, value) => void (made.attrs[name] = value),
    getAttribute: (name) => made.attrs[name] ?? null,
    removeAttribute: (name) => void delete made.attrs[name],
    addEventListener: (_type, fn) => void (made.click = fn),
  };
  return made;
}

function setUp(note: SpecLinkNote | null, options: { allow?: boolean; refuse?: string } = {}) {
  const el = node();
  const state = { note, calls: [] as string[] };
  const run = (name: string) => async (link: string) => {
    state.calls.push(`${name} ${link}`);
    if (options.refuse) throw new Error(options.refuse);
  };
  const show = mountSpecLinkNote(el as unknown as HTMLElement, {
    note: () => state.note,
    ...(options.allow === false ? {} : { allow: run('allow'), disallow: run('remove') }),
  });
  show();
  const [text, button, error] = el.children;
  return { el, text, button, error, state, show };
}

const link: SpecLinkNote = { link: 'out', real: '/shared/specs' };

test('an outside folder can be allowed, and the access removed', async () => {
  const { el, text, button, state, show } = setUp(link);
  assert.match(text.textContent, /outside your project: \/shared\/specs\. Specs in it are read only if you allow it/);
  assert.equal(button.textContent, 'Allow');
  button.click();
  button.click();
  assert.deepEqual(state.calls, ['allow out']);
  state.note = { ...link, allowed: true };
  show();
  assert.match(text.textContent, /Allowed on this computer/);
  assert.equal(button.textContent, 'Remove access');
  assert.equal(button.getAttribute('aria-disabled'), null);
  button.click();
  assert.deepEqual(state.calls, ['allow out', 'remove out']);
  state.note = null;
  show();
  assert.equal(el.hidden, true);
});

test('a refusal is shown in place', async () => {
  const { button, error } = setUp(link, { refuse: 'Too wide' });
  button.click();
  await new Promise((done) => setImmediate(done));
  assert.equal(error.textContent, 'Too wide');
  assert.equal(error.attrs.role, 'alert');
  assert.equal(button.getAttribute('aria-disabled'), null);
});

test('no button for a folder around the workspace, or a host that cannot allow', () => {
  assert.equal(setUp({ ...link, around: true }).button.hidden, true);
  assert.equal(setUp(link, { allow: false }).button.hidden, true);
});
