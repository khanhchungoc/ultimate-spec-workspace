import test from 'node:test';
import assert from 'node:assert/strict';
import { changesLabelText, createChangesList, fileBadgeHtml, renderChangesPanelHtml, splitPath } from '../src/ui/changesList.ts';

type Item = Parameters<typeof renderChangesPanelHtml>[0]['items'][number];

function item(path: string, over: Record<string, unknown> = {}, flags: { changing?: boolean; open?: boolean } = {}): Item {
  return {
    summary: {
      path,
      status: 'changed',
      changeCount: 2,
      lines: [
        { entryId: 'e1', kind: 'modified', text: 'Paragraph under “Scope” edited' },
        { entryId: 'e2', kind: 'added', text: 'Heading “New” added' },
      ],
      ...over,
    },
    changing: flags.changing ?? false,
    open: flags.open ?? false,
  } as Item;
}

test('changesLabelText', () => {
  assert.equal(changesLabelText([]), '');
  assert.equal(changesLabelText([item('a.md')]), '1 file changed');
  assert.equal(changesLabelText([item('a.md'), item('b.md'), item('c.md')]), '3 files changed');
  assert.equal(changesLabelText([item('a.md'), item('b.md', {}, { changing: true })]), '2 files changing');
});

test('fileBadgeHtml: count pill for changed files, a word for new / deleted', () => {
  assert.equal(fileBadgeHtml(item('a.md').summary), '<span class="sb-changes-count" title="2 changes" aria-label="2 changes">2</span>');
  assert.ok(fileBadgeHtml(item('a.md', { changeCount: 1 }).summary).includes('aria-label="1 change">1<'));
  assert.ok(fileBadgeHtml(item('a.md', { status: 'added' }).summary).includes('>New file<'));
  assert.ok(fileBadgeHtml(item('a.md', { status: 'deleted' }).summary).includes('>Deleted<'));
  assert.ok(!fileBadgeHtml(item('a.md').summary).includes('+'));
});

test('splitPath', () => {
  assert.deepEqual(splitPath('a.md'), { name: 'a.md', folder: '' });
  assert.deepEqual(splitPath('specs/orders/a.md'), { name: 'a.md', folder: 'specs/orders' });
  assert.deepEqual(splitPath('specs\\orders\\a.md'), { name: 'a.md', folder: 'specs\\orders' });
  assert.deepEqual(splitPath('/a.md'), { name: 'a.md', folder: '' });
});

test('rows show name and folder separately, no line rows or chevrons', () => {
  const html = renderChangesPanelHtml({ items: [item('specs/orders/a.md'), item('b.md')], activePath: 'b.md' });
  assert.ok(html.includes('>a.md</button>'));
  assert.ok(html.includes('<bdi>specs/orders</bdi>'));
  assert.ok(html.includes('title="specs/orders/a.md"'));
  assert.ok(html.includes('aria-label="Open specs/orders/a.md"'));
  assert.equal((html.match(/sb-changes-folder"/g) ?? []).length, 1, 'no folder line for root file');
  for (const bad of ['sb-changes-lines', 'chevron', 'toggle-file', 'data-act="jump"', 'accept-line', 'reject-line'])
    assert.ok(!html.includes(bad), bad);
  assert.ok(html.includes('aria-label="2 changes">2<'));
});

test('panel escapes paths', () => {
  const html = renderChangesPanelHtml({ items: [item('<b>x</b>/<img src=x onerror=1>.md')], activePath: '' });
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
});

test('reject disabled while changing, enabled otherwise', () => {
  const state = { items: [item('a.md', {}, { changing: true }), item('b.md')], activePath: 'a.md' };
  const html = renderChangesPanelHtml(state);
  const rejects = html.match(/<button[^>]*sb-changes-reject-file[^>]*>/g) ?? [];
  const disabled = rejects.filter((b) => b.includes(' disabled'));
  assert.equal(disabled.length, 1);
  assert.equal(rejects.length, 2);
  assert.ok(disabled.every((b) => b.includes('title="Still being changed"')));
  assert.ok(html.includes('Updating…'));
});

test('prev/next index and counts header', () => {
  const items = [item('a.md'), item('b.md'), item('c.md')];
  assert.ok(renderChangesPanelHtml({ items, activePath: 'b.md' }).includes('2 / 3'));
  assert.ok(renderChangesPanelHtml({ items, activePath: '' }).includes('– / 3'));
  assert.ok(renderChangesPanelHtml({ items, activePath: 'a.md' }).includes('sb-changes-count">3 files<'));
  assert.ok(renderChangesPanelHtml({ items: [items[0]], activePath: '' }).includes('sb-changes-count">1 file<'));
});

test('added and deleted files: titles', () => {
  const items = [
    item('new.md', { status: 'added', lines: [] }),
    item('gone.md', { status: 'deleted', lines: [] }),
  ];
  const html = renderChangesPanelHtml({ items, activePath: '' });
  assert.ok(html.includes('title="Delete file"'));
  assert.ok(html.includes('title="Forget deleted file"'));
  assert.ok(html.includes('title="Restore file"'));
  assert.ok(html.includes('New file'));
  assert.ok(html.includes('Deleted'));
});

test('Accept / Reject sit in a hover group; Accept all is in the footer', () => {
  const html = renderChangesPanelHtml({ items: [item('a.md', {}, { open: true }), item('b.md')], activePath: 'a.md' });
  assert.equal((html.match(/class="sb-changes-actions"/g) ?? []).length, 2);
  assert.ok(html.indexOf('data-act="accept-all"') > html.indexOf('sb-changes-body'));
});

function createStubDoc(): Document {
  class StubEl {
    tagName: string;
    className = '';
    id = '';
    type = '';
    hidden = false;
    textContent = '';
    innerHTML = '';
    children: StubEl[] = [];
    attrs = new Map<string, string>();
    classList = {
      _set: new Set<string>(),
      toggle: (name: string, force?: boolean) => {
        if (force === undefined) force = !this.classList._set.has(name);
        if (force) this.classList._set.add(name);
        else this.classList._set.delete(name);
        return force;
      },
    };
    style = { setProperty: () => {} };
    constructor(tag: string) { this.tagName = tag.toUpperCase(); }
    setAttribute(k: string, v: string) { this.attrs.set(k, v); }
    getAttribute(k: string) { return this.attrs.get(k) ?? null; }
    append(...nodes: StubEl[]) { this.children.push(...nodes); }
    addEventListener() {}
    contains() { return false; }
    querySelector(sel: string): StubEl | null {
      if (sel === '.sb-changes-label-text') {
        this._labelText ??= new StubEl('span');
        return this._labelText;
      }
      if (sel === '.sb-changes-position-btn') {
        this._posBtn ??= new StubEl('button');
        return this._posBtn;
      }
      if (sel === '.sb-changes-accept-file') {
        this._acceptBtn ??= new StubEl('button');
        return this._acceptBtn;
      }
      if (sel === '.sb-changes-reject-file') {
        this._rejectBtn ??= new StubEl('button');
        return this._rejectBtn;
      }
      return null;
    }
    _labelText?: StubEl;
    _posBtn?: StubEl;
    _acceptBtn?: StubEl;
    _rejectBtn?: StubEl;
    disabled = false;
    title = '';
    querySelectorAll() { return []; }
    remove() {}
  }
  return {
    activeElement: null,
    createElement: (tag: string) => new StubEl(tag) as unknown as HTMLElement,
  } as unknown as Document;
}

test('createChangesList auto-opens when changes appear, stays minimised after dismiss, and re-opens on next batch', () => {
  const noop = () => {};
  const ctrl = createChangesList(createStubDoc(), {
    onOpenFile: noop,
    onAcceptFile: noop,
    onRejectFile: noop,
    onAcceptAll: noop,
    onRejectAll: noop,
    onPrevFile: noop,
    onNextFile: noop,
  });
  const [panel, , label] = Array.from((ctrl.el as unknown as { children: Array<{ hidden: boolean }> }).children);

  ctrl.render({ items: [], activePath: '' });
  assert.equal(ctrl.isOpen(), false);

  // First change appears -> slides open automatically, pill hidden.
  ctrl.render({ items: [item('a.md')], activePath: '' });
  assert.equal(ctrl.isOpen(), true);
  assert.equal(panel.hidden, false);
  assert.equal(label.hidden, true);

  // User dismisses into pill -> stays minimised even when more changes arrive.
  ctrl.close();
  assert.equal(ctrl.isOpen(), false);
  assert.equal(panel.hidden, true);
  assert.equal(label.hidden, false);

  ctrl.render({ items: [item('a.md'), item('b.md')], activePath: '' });
  assert.equal(ctrl.isOpen(), false);
  assert.equal(label.hidden, false);

  // All changes cleared, then a new change arrives -> auto-opens again.
  ctrl.render({ items: [], activePath: '' });
  assert.equal(ctrl.isOpen(), false);
  ctrl.render({ items: [item('c.md')], activePath: '' });
  assert.equal(ctrl.isOpen(), true);
  assert.equal(panel.hidden, false);

  // Collapsed bar shows file count and X / N position, plus Accept/Reject for active file.
  ctrl.close();
  ctrl.render({ items: [item('a.md'), item('c.md')], activePath: 'c.md' });
  const bar = label as unknown as {
    _labelText?: { textContent: string };
    _posBtn?: { textContent: string };
    _acceptBtn?: { disabled: boolean };
    _rejectBtn?: { disabled: boolean };
  };
  assert.equal(bar._labelText?.textContent, '2 files changed');
  assert.equal(bar._posBtn?.textContent, '2 / 2');
  assert.equal(bar._acceptBtn?.disabled, false);
  assert.equal(bar._rejectBtn?.disabled, false);

  ctrl.render({ items: [item('a.md')], activePath: 'other.md' });
  assert.equal(bar._acceptBtn?.disabled, true);
  assert.equal(bar._rejectBtn?.disabled, true);
});
