import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptBlockDiff,
  acceptTableRowDiff,
  computeSpecDiff,
  computeWordDiff,
  rejectBlockDiff,
  rejectTableRowDiff,
} from '../src/diff/diffEngine.ts';
import { createJumpPillController, renderDiffBlockHtml } from '../src/diff/diffUi.ts';
import { diffBaseText, editKeepsReviewInSync } from '../src/diff/compareSession.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { renderInlineMarkdown } from '../src/markdown/renderer.ts';

test('prose word-level diff captures additions and deletions while preserving whitespace', () => {
  const oldMd = '# Auth Spec\n\nThe system MUST validate tokens on every request.';
  const newMd = '# Auth Spec\n\nThe system SHOULD validate JWT tokens cleanly on every API request.';

  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'modified');
  assert.ok(diff[0].wordTokens);

  const tokens = diff[0].wordTokens;
  assert.ok(tokens.some((t) => t.kind === 'del' && t.text === 'MUST'));
  assert.ok(tokens.some((t) => t.kind === 'add' && t.text === 'SHOULD'));
  assert.ok(tokens.some((t) => t.kind === 'add' && t.text.includes('JWT')));
  assert.ok(tokens.some((t) => t.kind === 'add' && t.text.includes('API')));

  // Reconstructing old and new text from tokens must be exact
  const reconstructedOld = tokens
    .filter((t) => t.kind !== 'add')
    .map((t) => t.text)
    .join('');
  const reconstructedNew = tokens
    .filter((t) => t.kind !== 'del')
    .map((t) => t.text)
    .join('');
  assert.equal(reconstructedOld, 'The system MUST validate tokens on every request.');
  assert.equal(reconstructedNew, 'The system SHOULD validate JWT tokens cleanly on every API request.');
});

test('block alignment keeps untouched blocks aligned when a section is inserted or deleted', () => {
  const oldMd = [
    '# Spec',
    '',
    'First paragraph stays identical.',
    '',
    'Second paragraph stays identical.',
  ].join('\n');

  const newMd = [
    '# Spec',
    '',
    'Newly inserted paragraph here.',
    '',
    'First paragraph stays identical.',
    '',
    'Second paragraph stays identical.',
  ].join('\n');

  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'added');
  assert.equal(diff[0].newBlock?.raw, 'Newly inserted paragraph here.');
});

test('Column-1-keyed table diff highlights changed cells, added rows, and removed rows', () => {
  const oldMd = [
    '| ID | Rule | Status |',
    '| :--- | :--- | :--- |',
    '| FR-1 | Login via email | Draft |',
    '| FR-2 | Reset password | Draft |',
    '| FR-3 | Legacy export | Deprecated |',
  ].join('\n');

  const newMd = [
    '| ID | Rule | Status |',
    '| :--- | :--- | :--- |',
    '| FR-1 | Login via email | Approved |',
    '| FR-2 | Reset password | Draft |',
    '| FR-4 | OAuth2 login | Draft |',
  ].join('\n');

  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'modified');
  assert.ok(diff[0].tableDiff);

  const rows = diff[0].tableDiff.rows;
  const fr1 = rows.find((r) => r.key === 'FR-1');
  assert.equal(fr1?.kind, 'modified');
  assert.deepEqual(fr1?.changedCols, [2]);

  const fr2 = rows.find((r) => r.key === 'FR-2');
  assert.equal(fr2?.kind, 'unchanged');

  const fr3 = rows.find((r) => r.key === 'FR-3');
  assert.equal(fr3?.kind, 'removed');

  const fr4 = rows.find((r) => r.key === 'FR-4');
  assert.equal(fr4?.kind, 'added');
});

test('table diff on duplicate or blank Column 1 keys: unlike rows are removed + added, similar rows modified', () => {
  const oldBlank = [
    '| Group | Value |',
    '| :--- | :--- |',
    '|  | Alpha |',
    '|  | Beta |',
  ].join('\n');
  const newBlank = [
    '| Group | Value |',
    '| :--- | :--- |',
    '|  | Alpha |',
    '|  | Gamma |',
  ].join('\n');

  const blankDiff = computeSpecDiff(oldBlank, newBlank);
  assert.equal(blankDiff.length, 1);
  const blankRows = blankDiff[0].tableDiff!.rows;
  assert.equal(blankRows.some((r) => r.kind === 'modified'), false);
  assert.equal(blankRows[0].kind, 'unchanged');
  assert.equal(blankRows[1].kind, 'removed');
  assert.equal(blankRows[2].kind, 'added');

  const oldDup = [
    '| Group | Value |',
    '| :--- | :--- |',
    '| Auth | One |',
    '| Auth | Two |',
  ].join('\n');
  const newDup = [
    '| Group | Value |',
    '| :--- | :--- |',
    '| Auth | One |',
    '| Auth | Two Updated |',
  ].join('\n');

  const dupDiff = computeSpecDiff(oldDup, newDup);
  const dupRows = dupDiff[0].tableDiff!.rows;
  // Half the cells still match ("Auth"), so the edit reads as one modified row.
  assert.deepEqual(dupRows.map((r) => r.kind), ['unchanged', 'modified']);
  assert.deepEqual(dupRows[1].changedCols, [1]);
});

test('completely new and completely removed tables are detected with tableDiff', () => {
  const base = '# Doc\n\nIntro.';
  const withTable = '# Doc\n\nIntro.\n\n| A | B |\n| :--- | :--- |\n| 1 | 2 |';

  const added = computeSpecDiff(base, withTable);
  assert.equal(added.length, 1);
  assert.equal(added[0].status, 'added');
  assert.equal(added[0].tableDiff?.rows[0].kind, 'added');

  const removed = computeSpecDiff(withTable, base);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].status, 'removed');
  assert.equal(removed[0].tableDiff?.rows[0].kind, 'removed');
});

test('acceptBlockDiff and rejectBlockDiff update target markdown cleanly for modified, added, and removed blocks', () => {
  const oldMd = '# Title\n\nOld paragraph one.\n\nOld paragraph two.';
  const newMd = '# Title\n\nNew paragraph one.\n\nInserted paragraph.';

  const diff = computeSpecDiff(oldMd, newMd);
  const modEntry = diff.find((d) => d.status === 'modified')!;
  const remEntry = diff.find((d) => d.status === 'removed')!;
  const addEntry = diff.find((d) => d.status === 'added')!;
  assert.ok(modEntry && remEntry && addEntry);

  // Accept all changes one by one into oldMd
  let reviewed = acceptBlockDiff(oldMd, newMd, modEntry.id);
  const afterMod = computeSpecDiff(reviewed, newMd);
  assert.equal(afterMod.some((d) => d.status === 'modified'), false);

  const rem2 = afterMod.find((d) => d.status === 'removed')!;
  reviewed = acceptBlockDiff(reviewed, newMd, rem2.id);

  const add2 = computeSpecDiff(reviewed, newMd).find((d) => d.status === 'added')!;
  reviewed = acceptBlockDiff(reviewed, newMd, add2.id);
  assert.deepEqual(computeSpecDiff(reviewed, newMd), []);

  // Reject all changes one by one from newMd
  let current = rejectBlockDiff(oldMd, newMd, modEntry.id);
  const remAfterRejectMod = computeSpecDiff(oldMd, current).find((d) => d.status === 'removed')!;
  current = rejectBlockDiff(oldMd, current, remAfterRejectMod.id);
  const addAfterRejectRem = computeSpecDiff(oldMd, current).find((d) => d.status === 'added')!;
  current = rejectBlockDiff(oldMd, current, addAfterRejectRem.id);
  assert.deepEqual(computeSpecDiff(oldMd, current), []);
});

test('acceptTableRowDiff and rejectTableRowDiff apply per-row accept/reject accurately', () => {
  const oldMd = [
    '| ID | Rule | Status |',
    '| :--- | :--- | :--- |',
    '| R1 | Old 1 | Draft |',
    '| R2 | Old 2 | Draft |',
    '| R3 | Old 3 | Draft |',
  ].join('\n');

  const newMd = [
    '| ID | Rule | Status |',
    '| :--- | :--- | :--- |',
    '| R1 | New 1 | Approved |',
    '| R2 | Old 2 | Draft |',
    '| R4 | Added 4 | Draft |',
  ].join('\n');

  const diff = computeSpecDiff(oldMd, newMd);
  const entry = diff[0];
  const r1 = entry.tableDiff!.rows.find((r) => r.key === 'R1')!;
  const r3 = entry.tableDiff!.rows.find((r) => r.key === 'R3')!;
  const r4 = entry.tableDiff!.rows.find((r) => r.key === 'R4')!;

  // Accept only R1 modification
  const acceptedR1 = acceptTableRowDiff(oldMd, newMd, entry.id, r1.rowIndex);
  const afterAcceptR1 = computeSpecDiff(acceptedR1, newMd)[0].tableDiff!.rows;
  assert.equal(afterAcceptR1.find((r) => r.key === 'R1')?.kind, 'unchanged');
  assert.equal(afterAcceptR1.find((r) => r.key === 'R3')?.kind, 'removed');
  assert.equal(afterAcceptR1.find((r) => r.key === 'R4')?.kind, 'added');

  // Accept R3 removal and R4 addition -> converges to zero diff
  const r3b = computeSpecDiff(acceptedR1, newMd)[0].tableDiff!.rows.find((r) => r.key === 'R3')!;
  const acceptedR3 = acceptTableRowDiff(acceptedR1, newMd, computeSpecDiff(acceptedR1, newMd)[0].id, r3b.rowIndex);
  const entryAfterR3 = computeSpecDiff(acceptedR3, newMd)[0];
  const r4b = entryAfterR3.tableDiff!.rows.find((r) => r.key === 'R4')!;
  const acceptedAll = acceptTableRowDiff(acceptedR3, newMd, entryAfterR3.id, r4b.rowIndex);
  assert.deepEqual(computeSpecDiff(acceptedAll, newMd), []);

  // Reject R4 addition and R3 removal from newMd
  const rejectedR4 = rejectTableRowDiff(oldMd, newMd, entry.id, r4.rowIndex);
  const entryAfterRejR4 = computeSpecDiff(oldMd, rejectedR4)[0];
  assert.equal(entryAfterRejR4.tableDiff!.rows.some((r) => r.key === 'R4'), false);

  const r3c = entryAfterRejR4.tableDiff!.rows.find((r) => r.key === 'R3')!;
  const rejectedR3 = rejectTableRowDiff(oldMd, rejectedR4, entryAfterRejR4.id, r3c.rowIndex);
  const entryAfterRejR3 = computeSpecDiff(oldMd, rejectedR3)[0];
  assert.equal(entryAfterRejR3.tableDiff!.rows.find((r) => r.key === 'R3')?.kind, 'unchanged');

  const r1c = entryAfterRejR3.tableDiff!.rows.find((r) => r.key === 'R1')!;
  const rejectedAll = rejectTableRowDiff(oldMd, rejectedR3, entryAfterRejR3.id, r1c.rowIndex);
  assert.deepEqual(computeSpecDiff(oldMd, rejectedAll), []);
});

test('diagram update detection flags htmlDiagram and mermaid code blocks with isDiagram', () => {
  const oldMd = [
    '# Architecture',
    '',
    '![Sequence v1](./diagrams/seq-v1.html)',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
  ].join('\n');

  const newMd = [
    '# Architecture',
    '',
    '![Sequence v2](./diagrams/seq-v1.html)',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B --> C',
    '```',
  ].join('\n');

  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 2);
  assert.equal(diff[0].isDiagram, true);
  assert.equal(diff[1].isDiagram, true);

  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('<span class="sb-diff-badge">Updated externally</span>'));
  assert.ok(html.includes('data-diff-act="accept"'));
  assert.ok(html.includes('data-diff-act="reject"'));
});

test('renderDiffBlockHtml renders prose tokens and table row diff markup with controls', () => {
  const oldMd = 'The system MUST log.\n\n| ID | Rule |\n| :--- | :--- |\n| R1 | Old |';
  const newMd = 'The system SHOULD log.\n\n| ID | Rule |\n| :--- | :--- |\n| R1 | New |\n| R2 | Extra |';

  const diff = computeSpecDiff(oldMd, newMd);
  const proseHtml = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(proseHtml.includes('<del class="sb-diff-del">MUST</del>'));
  assert.ok(proseHtml.includes('<ins class="sb-diff-add">SHOULD</ins>'));

  const tableHtml = renderDiffBlockHtml(diff[1], renderInlineMarkdown);
  assert.ok(tableHtml.includes('sb-diff-row-modified'));
  assert.ok(tableHtml.includes('sb-diff-row-added'));
  assert.ok(tableHtml.includes('<del class="sb-diff-del">Old</del> → <ins class="sb-diff-add">New</ins>'));
  assert.ok(tableHtml.includes('data-diff-row-act="accept"'));
  assert.ok(tableHtml.includes('data-diff-row-act="reject"'));
});

test('acceptTableRowDiff and rejectTableRowDiff work on duplicate-key tables', () => {
  // The changed row shares under half its cells with the old one, so it stays removed + added.
  const oldMd = '| Group | Val | Note |\n| :--- | :--- | :--- |\n| Auth | A | x |\n| Auth | B | y |';
  const newMd = '| Group | Val | Note |\n| :--- | :--- | :--- |\n| Auth | A | x |\n| Auth | C | z |';

  const diff = computeSpecDiff(oldMd, newMd);
  const remRow = diff[0].tableDiff!.rows.find((r) => r.kind === 'removed')!;
  const addRow = diff[0].tableDiff!.rows.find((r) => r.kind === 'added')!;

  const afterAcceptRem = acceptTableRowDiff(oldMd, newMd, diff[0].id, remRow.rowIndex);
  const diff2 = computeSpecDiff(afterAcceptRem, newMd);
  assert.equal(diff2[0].tableDiff!.rows.some((r) => r.kind === 'removed'), false);
  const addRow2 = diff2[0].tableDiff!.rows.find((r) => r.kind === 'added')!;
  const afterAcceptAdd = acceptTableRowDiff(afterAcceptRem, newMd, diff2[0].id, addRow2.rowIndex);
  assert.deepEqual(computeSpecDiff(afterAcceptAdd, newMd), []);

  const afterRejectAdd = rejectTableRowDiff(oldMd, newMd, diff[0].id, addRow.rowIndex);
  const diff3 = computeSpecDiff(oldMd, afterRejectAdd);
  const remRow3 = diff3[0].tableDiff!.rows.find((r) => r.kind === 'removed')!;
  const afterRejectRem = rejectTableRowDiff(oldMd, afterRejectAdd, diff3[0].id, remRow3.rowIndex);
  assert.deepEqual(computeSpecDiff(oldMd, afterRejectRem), []);
});

test('createJumpPillController manages visibility, jump navigation, and accept/reject all', () => {
  class StubElement {
    tagName: string;
    className = '';
    hidden = false;
    style: Record<string, string> = {};
    textContent = '';
    attrs = new Map<string, string>();
    children: StubElement[] = [];
    listeners = new Map<string, Array<(ev: any) => void>>();
    ownerDocument: any;
    private _innerHTML = '';

    constructor(tag: string, ownerDocument: any) {
      this.tagName = tag.toUpperCase();
      this.ownerDocument = ownerDocument;
    }

    set innerHTML(html: string) {
      this._innerHTML = html;
      this.children = [];
      const metaEl = new StubElement('span', this.ownerDocument);
      metaEl.className = 'sb-jump-compare-meta';
      const countEl = new StubElement('span', this.ownerDocument);
      countEl.className = 'sb-jump-count';
      const prevBtn = new StubElement('button', this.ownerDocument);
      prevBtn.attrs.set('data-jump-act', 'prev');
      const nextBtn = new StubElement('button', this.ownerDocument);
      nextBtn.attrs.set('data-jump-act', 'next');
      const sepEl = new StubElement('span', this.ownerDocument);
      sepEl.className = 'sb-jump-sep';
      const accBtn = new StubElement('button', this.ownerDocument);
      accBtn.attrs.set('data-jump-act', 'accept-all');
      const rejBtn = new StubElement('button', this.ownerDocument);
      rejBtn.attrs.set('data-jump-act', 'reject-all');
      const exitSepEl = new StubElement('span', this.ownerDocument);
      exitSepEl.className = 'sb-jump-sep sb-jump-exit-sep';
      const exitBtn = new StubElement('button', this.ownerDocument);
      exitBtn.attrs.set('data-jump-act', 'exit-compare');
      this.children.push(metaEl, countEl, prevBtn, nextBtn, sepEl, accBtn, rejBtn, exitSepEl, exitBtn);
    }

    get innerHTML() {
      return this._innerHTML;
    }

    appendChild(child: StubElement) {
      this.children.push(child);
      return child;
    }

    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }

    getAttribute(k: string) {
      return this.attrs.get(k) ?? null;
    }

    closest(selector: string) {
      if (selector === '[data-jump-act]' && this.attrs.has('data-jump-act')) return this;
      return null;
    }

    querySelector(selector: string): StubElement | null {
      if (selector.startsWith('.')) {
        const cls = selector.slice(1);
        return this.children.find((c) => c.className.split(/\s+/).includes(cls)) ?? null;
      }
      const m = selector.match(/^\[([^=]+)="([^"]+)"\]$/);
      if (m) {
        return this.children.find((c) => c.attrs.get(m[1]) === m[2]) ?? null;
      }
      return null;
    }

    addEventListener(type: string, fn: (ev: any) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }

    removeEventListener(type: string, fn: (ev: any) => void) {
      const list = this.listeners.get(type) ?? [];
      this.listeners.set(type, list.filter((f) => f !== fn));
    }

    dispatchClick(target: StubElement) {
      for (const fn of this.listeners.get('click') ?? []) {
        fn({ target });
      }
    }

    remove() {}
  }

  const fakeDoc: any = {
    createElement(tag: string) {
      return new StubElement(tag, fakeDoc);
    },
  };
  const container = new StubElement('div', fakeDoc) as unknown as HTMLElement;

  const jumped: string[] = [];
  let acceptedAll = 0;
  let rejectedAll = 0;
  let exitedCompare = 0;

  const ctrl = createJumpPillController(container, {
    onJump: (id) => jumped.push(id),
    onAcceptAll: () => acceptedAll++,
    onRejectAll: () => rejectedAll++,
    onExitCompare: () => exitedCompare++,
  });

  const pill = (container as unknown as StubElement).children[0];
  assert.equal(pill.hidden, true);
  assert.equal(pill.style.display, 'none');

  const entries = computeSpecDiff('Para 1\n\nPara 2', 'Para 1 edit\n\nPara 2 edit');
  ctrl.update(entries);
  assert.equal(pill.hidden, false);
  assert.equal(pill.style.display, '');
  assert.equal(pill.querySelector('.sb-jump-count')?.textContent, '2 sections updated');

  pill.dispatchClick(pill.querySelector('[data-jump-act="next"]')!);
  pill.dispatchClick(pill.querySelector('[data-jump-act="next"]')!);
  pill.dispatchClick(pill.querySelector('[data-jump-act="prev"]')!);
  assert.deepEqual(jumped, [entries[0].id, entries[1].id, entries[0].id]);

  // Version History compare mode stays visible even with 0 differences, drops redundant Hide All, and exposes Restore + Exit.
  ctrl.setMode('compare');
  ctrl.setCompareInfo({ shortHash: 'cbecd39', label: 'feat: latest · Claude · 1 hour ago' });
  const count = () => pill.querySelector('.sb-jump-count')?.textContent;
  // Only the total until the first arrow step, then the place in the list.
  assert.equal(count(), '2');
  assert.match((pill as unknown as { title: string }).title, /^vs cbecd39: feat: latest/);
  pill.dispatchClick(pill.querySelector('[data-jump-act="next"]')!);
  assert.equal(count(), '1/2');
  pill.dispatchClick(pill.querySelector('[data-jump-act="next"]')!);
  assert.equal(count(), '2/2');
  assert.equal(pill.querySelector('[data-jump-act="accept-all"]')?.hidden, true);
  assert.ok(pill.querySelector('[data-jump-act="reject-all"]')?.innerHTML.includes('<span>Restore</span>'));
  assert.equal(pill.querySelector('[data-jump-act="exit-compare"]')?.hidden, false);

  ctrl.update([]);
  assert.equal(pill.hidden, false);
  assert.equal(pill.querySelector('.sb-jump-count')?.textContent, 'No changes');
  assert.equal(pill.querySelector('[data-jump-act="prev"]')?.hidden, true);
  assert.equal(pill.querySelector('[data-jump-act="exit-compare"]')?.hidden, false);
  pill.dispatchClick(pill.querySelector('[data-jump-act="exit-compare"]')!);
  assert.equal(exitedCompare, 1);

  ctrl.setCompareInfo(null);
  ctrl.setMode('review');
  ctrl.update(entries);
  assert.equal(pill.querySelector('.sb-jump-count')?.textContent, '2 sections updated');
  assert.equal(pill.querySelector('[data-jump-act="accept-all"]')?.textContent, 'Accept All');

  pill.dispatchClick(pill.querySelector('[data-jump-act="accept-all"]')!);
  pill.dispatchClick(pill.querySelector('[data-jump-act="reject-all"]')!);
  assert.equal(acceptedAll, 1);
  assert.equal(rejectedAll, 1);

  ctrl.update([]);
  assert.equal(pill.hidden, true);
  assert.equal(pill.style.display, 'none');
  ctrl.destroy();
});

test('table diff detects an inserted column in the middle even with duplicate Column 1 keys', () => {
  const oldMd = [
    '| Priority | Feature | Specification |',
    '| :--- | :--- | :--- |',
    '| **Must** | Companion Design | Side-by-side layout |',
    '| **Must** | Overlay Drawer | Collapsible left rail |',
    '| **Should** | Settings Panel | Font size and theme |',
  ].join('\n');

  const newMd = [
    '| Priority | Status | Feature | Specification |',
    '| :--- | :--- | :--- | :--- |',
    '| **Must** | Completed | Companion Design | Side-by-side layout |',
    '| **Must** | Completed | Overlay Drawer | Collapsible left rail |',
    '| **Should** | Planned | Settings Panel | Font size and theme |',
  ].join('\n');

  const entries = computeSpecDiff(oldMd, newMd);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].status, 'modified');
  const td = entries[0].tableDiff!;
  assert.deepEqual(
    td.columns?.map((c) => ({ header: c.header, kind: c.kind })),
    [
      { header: 'Priority', kind: 'unchanged' },
      { header: 'Status', kind: 'added' },
      { header: 'Feature', kind: 'unchanged' },
      { header: 'Specification', kind: 'unchanged' },
    ]
  );
  assert.equal(td.rows.length, 3);
  assert.ok(td.rows.every((r) => r.kind === 'modified'));
  assert.deepEqual(td.rows[0].changedCols, [1]);
  assert.equal(td.rows[2].newRow?.[1], 'Planned');

  const html = renderDiffBlockHtml(entries[0], renderInlineMarkdown);
  assert.ok(!html.includes('<colgroup>'));
  const sizedHtml = renderDiffBlockHtml(entries[0], renderInlineMarkdown, 'compare', [80, 90, 140, 320]);
  assert.ok(sizedHtml.includes('<colgroup>'));
  assert.ok(sizedHtml.includes('table-layout:fixed;width:694px;'));
  assert.ok(sizedHtml.includes('width:64px;min-width:64px;'));
  assert.ok(html.includes('<th class="sb-diff-col-added"><ins class="sb-diff-add">Status</ins></th>'));
  assert.ok(html.includes('<td class="sb-diff-col-added"><ins class="sb-diff-add">Completed</ins></td>'));
  assert.ok(!html.includes('→'));
});

test('table diff detects a prepended column and removed column while keeping row alignment', () => {
  const oldMd = [
    '| ID | Rule | Legacy |',
    '| :--- | :--- | :--- |',
    '| R-1 | Validate | old1 |',
    '| R-2 | Persist | old2 |',
  ].join('\n');

  const newMd = [
    '| Phase | ID | Rule |',
    '| :--- | :--- | :--- |',
    '| P1 | R-1 | Validate strictly |',
    '| P2 | R-2 | Persist |',
    '| P3 | R-3 | Audit |',
  ].join('\n');

  const entries = computeSpecDiff(oldMd, newMd);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].status, 'modified');
  const td = entries[0].tableDiff!;
  assert.deepEqual(
    td.columns?.map((c) => ({ header: c.header, kind: c.kind })),
    [
      { header: 'Phase', kind: 'added' },
      { header: 'ID', kind: 'unchanged' },
      { header: 'Rule', kind: 'unchanged' },
      { header: 'Legacy', kind: 'removed' },
    ]
  );
  assert.equal(td.rows[0].kind, 'modified');
  assert.equal(td.rows[0].key, 'R-1');
  assert.deepEqual(td.rows[0].changedCols, [0, 2, 3]);
  assert.equal(td.rows[2].kind, 'added');
  assert.equal(td.rows[2].key, 'R-3');

  const html = renderDiffBlockHtml(entries[0], renderInlineMarkdown);
  assert.ok(html.includes('<th class="sb-diff-col-added"><ins class="sb-diff-add">Phase</ins></th>'));
  assert.ok(html.includes('<th class="sb-diff-col-removed"><del class="sb-diff-del">Legacy</del></th>'));
  assert.ok(html.includes('<del class="sb-diff-del">Validate</del> → <ins class="sb-diff-add">Validate strictly</ins>'));

  assert.equal(acceptBlockDiff(oldMd, newMd, entries[0].id), newMd);
  assert.equal(rejectBlockDiff(oldMd, newMd, entries[0].id), oldMd);
});

test('computeSpecDiff ignores table column width changes in table-config comments', () => {
  const baseTable = [
    '| ID | Rule |',
    '| :--- | :--- |',
    '| R-1 | Must keep |',
  ].join('\n');

  const withWidths = `<!-- table-config: widths=180,260 -->\n${baseTable}`;
  const withDifferentWidths = `<!-- table-config: widths=240,320 -->\n${baseTable}`;
  assert.deepEqual(computeSpecDiff(baseTable, withWidths), []);
  assert.deepEqual(computeSpecDiff(withWidths, baseTable), []);
  assert.deepEqual(computeSpecDiff(withWidths, withDifferentWidths), []);

  const freezeOnly = `<!-- table-config: freeze=2 -->\n${baseTable}`;
  const freezeAndWidths = `<!-- table-config: freeze=2 widths=200,300 -->\n${baseTable}`;
  assert.deepEqual(computeSpecDiff(freezeOnly, freezeAndWidths), []);

  // Real freeze-column changes are still tracked
  const freezeChanged = `<!-- table-config: freeze=3 widths=200,300 -->\n${baseTable}`;
  const freezeDiffs = computeSpecDiff(freezeOnly, freezeChanged);
  assert.equal(freezeDiffs.length, 1);
  assert.equal(freezeDiffs[0].status, 'modified');
});

test('compare mode labels diff controls Hide / Restore for blocks and table rows', () => {
  const oldMd = 'The system MUST log.\n\n| ID | Rule |\n| :--- | :--- |\n| R1 | Old |';
  const newMd = 'The system SHOULD log.\n\n| ID | Rule |\n| :--- | :--- |\n| R1 | New |';
  const diff = computeSpecDiff(oldMd, newMd);
  const review = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(review.includes('title="Accept change"'));
  assert.ok(review.includes('title="Reject change"'));
  const prose = renderDiffBlockHtml(diff[0], renderInlineMarkdown, 'compare');
  assert.ok(prose.includes('title="Hide change"'));
  assert.ok(prose.includes('title="Restore old version"'));
  assert.ok(prose.includes('data-diff-act="reject"'));
  const table = renderDiffBlockHtml(diff[1], renderInlineMarkdown, 'compare');
  assert.ok(table.includes('title="Hide row"'));
  assert.ok(table.includes('title="Restore old row"'));
  assert.ok(!table.includes('Reject row'));

  const histProse = renderDiffBlockHtml(diff[0], renderInlineMarkdown, 'history');
  assert.ok(!histProse.includes('data-diff-act='));
  const histTable = renderDiffBlockHtml(diff[1], renderInlineMarkdown, 'history');
  assert.ok(!histTable.includes('data-diff-row-act='));
  assert.ok(!histTable.includes('data-diff-act='));
});

test('compare session: diff base and whether user edits move the AI-review snapshot', () => {
  const session = { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', label: 'x', baseText: 'old' };
  assert.equal(diffBaseText(null, 'reviewed'), 'reviewed');
  assert.equal(diffBaseText(session, 'reviewed'), 'old');
  // Normal view: in sync only when no changes are shown.
  assert.equal(editKeepsReviewInSync(null, 'a', 'b', 0), true);
  assert.equal(editKeepsReviewInSync(null, 'a', 'a', 2), false);
  // Comparing: the shown diff is the old-version diff; follow the AI-review state itself.
  assert.equal(editKeepsReviewInSync(session, 'same', 'same', 5), true);
  assert.equal(editKeepsReviewInSync(session, 'reviewed', 'ai-edited', 0), false);
});

test('removed blocks record the current block they stood before (or none at the end)', () => {
  const oldMd = '# Spec\n\nKeep one.\n\nGone middle.\n\nKeep two.\n\nGone end.\n';
  const newMd = '# Spec\n\nKeep one.\n\nKeep two.\n';
  const entries = computeSpecDiff(oldMd, newMd);
  const removed = entries.filter((e) => e.status === 'removed');
  assert.equal(removed.length, 2);
  const keepTwo = parseSpecBlocks(newMd).find((b) => b.raw === 'Keep two.');
  assert.ok(keepTwo);
  assert.equal(removed[0].oldBlock?.raw, 'Gone middle.');
  assert.equal(removed[0].beforeNewBlockId, keepTwo.id);
  assert.equal(removed[1].oldBlock?.raw, 'Gone end.');
  assert.equal(removed[1].beforeNewBlockId, undefined);
  assert.equal(entries.find((e) => e.status !== 'removed')?.beforeNewBlockId, undefined);
});

test('a removed block next to an added one anchors before the added block', () => {
  const entries = computeSpecDiff('A.\n\nOld para.\n\nC.\n', 'A.\n\n| X |\n| :- |\n| new |\n\nC.\n');
  const removed = entries.find((e) => e.status === 'removed');
  const added = entries.find((e) => e.status === 'added');
  assert.ok(removed && added);
  assert.equal(removed.beforeNewBlockId, added.newBlock?.id);
});

const stepsTable = (rows: string[]) => `| Step | Actor | Note |\n|---|---|---|\n${rows.join('\n')}\n`;
const kinds = (md1: string, md2: string) =>
  computeSpecDiff(md1, md2)[0].tableDiff!.rows.map((r) => r.kind);

test('table row with an edited first cell is one modified row, next to a row inserted in the middle', () => {
  const oldMd = stepsTable(['| Login | User | ok |', '| Search | User | ok |', '| Pay | System | ok |']);
  const newMd = stepsTable(['| Log in | User | ok |', '| Search | User | ok |', '| New | User | x |', '| Pay | System | ok |']);
  const rows = computeSpecDiff(oldMd, newMd)[0].tableDiff!.rows;
  assert.deepEqual(rows.map((r) => r.kind), ['modified', 'unchanged', 'added', 'unchanged']);
  assert.equal(rows[0].key, 'Log in');
  assert.equal(rows[0].oldKey, 'Login');
  assert.deepEqual(rows[0].changedCols, [0]);

  const entryId = computeSpecDiff(oldMd, newMd)[0].id;
  // Accept moves the reviewed copy to the new first cell; reject restores the old one.
  const accepted = acceptTableRowDiff(oldMd, newMd, entryId, rows[0].rowIndex);
  assert.match(accepted, /\| Log in \| User \| ok \|/);
  assert.doesNotMatch(accepted, /\| Login \|/);
  assert.deepEqual(kinds(accepted, newMd), ['unchanged', 'unchanged', 'added', 'unchanged']);
  const rejected = rejectTableRowDiff(oldMd, newMd, entryId, rows[0].rowIndex);
  assert.match(rejected, /\| Login \| User \| ok \|/);
  assert.match(rejected, /\| New \| User \| x \|/);
});

test('table with repeated first cells shows edited rows as modified and the inserted row as added', () => {
  const t = (rows: string[]) => `| Actor | Action | Result |\n|---|---|---|\n${rows.join('\n')}\n`;
  const oldMd = t(['| User | Login | ok |', '| User | Search | ok |', '| System | Pay | ok |']);
  const newMd = t(['| User | Login | fine |', '| User | Browse | new |', '| User | Search | ok |', '| System | Pay | done |']);
  const entry = computeSpecDiff(oldMd, newMd)[0];
  const rows = entry.tableDiff!.rows;
  assert.deepEqual(rows.map((r) => r.kind), ['modified', 'added', 'unchanged', 'modified']);
  assert.deepEqual(rows[0].changedCols, [2]);
  assert.equal(rows[0].oldKey, undefined);

  const accepted = acceptTableRowDiff(oldMd, newMd, entry.id, rows[3].rowIndex);
  assert.match(accepted, /\| System \| Pay \| done \|/);
  assert.deepEqual(kinds(accepted, newMd), ['modified', 'added', 'unchanged', 'unchanged']);
  const rejected = rejectTableRowDiff(oldMd, newMd, entry.id, rows[0].rowIndex);
  assert.match(rejected, /\| User \| Login \| ok \|/);
  assert.match(rejected, /\| User \| Browse \| new \|/);
});

test('rows sharing less than half their cells stay removed + added', () => {
  const oldMd = stepsTable(['| A | x | 1 |', '| Login | User | ok |', '| Z | z | 9 |']);
  const newMd = stepsTable(['| A | x | 1 |', '| Refund | Admin | ok |', '| Z | z | 9 |']);
  assert.deepEqual(kinds(oldMd, newMd), ['unchanged', 'removed', 'added', 'unchanged']);
});

test('computeWordDiff stays fast and precise on very long text', () => {
  const words = Array.from({ length: 20000 }, (_, i) => `w${i}`);
  const oldText = words.join(' ');
  const newText = words.map((w, i) => (i === 10000 ? 'CHANGED' : w)).join(' ');
  const t0 = Date.now();
  const tokens = computeWordDiff(oldText, newText);
  assert.ok(Date.now() - t0 < 1000);
  assert.deepEqual(
    tokens.filter((t) => t.kind !== 'equal').map((t) => [t.kind, t.text]),
    [['del', 'w10000'], ['add', 'CHANGED']]
  );
  // Completely different long texts: no huge comparison table, just removed + added.
  const other = words.map((w) => `x${w}`).join(' ');
  const t1 = Date.now();
  const all = computeWordDiff(oldText, other);
  assert.ok(Date.now() - t1 < 1000);
  assert.equal(all.filter((t) => t.kind === 'del').map((t) => t.text).join(''), oldText);
});

test('frontmatter diff produces a Field/Value tableDiff and renders like a markdown table', () => {
  const oldMd = [
    '---',
    'title: Auth Spec',
    'status: Draft',
    'owner: Alice',
    'tags:',
    '  - auth',
    '  - v1',
    '---',
    '',
    '# Body',
  ].join('\n');

  const newMd = [
    '---',
    'title: Auth Spec',
    'status: Approved',
    'reviewer: Bob',
    'tags:',
    '  - auth',
    '  - v2',
    '---',
    '',
    '# Body',
  ].join('\n');

  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'modified');
  assert.ok(diff[0].tableDiff);
  assert.deepEqual(diff[0].tableDiff.headers, ['Field', 'Value']);

  const rows = diff[0].tableDiff.rows;
  assert.equal(rows.find((r) => r.key === 'title')?.kind, 'unchanged');
  assert.equal(rows.find((r) => r.key === 'status')?.kind, 'modified');
  assert.deepEqual(rows.find((r) => r.key === 'status')?.changedCols, [1]);
  assert.equal(rows.find((r) => r.key === 'owner')?.kind, 'removed');
  assert.equal(rows.find((r) => r.key === 'reviewer')?.kind, 'added');
  assert.equal(rows.find((r) => r.key === 'tags')?.kind, 'modified');

  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.match(html, /class="spec-table-wrap sb-diff-table-wrap"/);
  assert.match(html, /<th>Field<\/th><th>Value<\/th>/);
  assert.match(html, /<del class="sb-diff-del">Draft<\/del> → <ins class="sb-diff-add">Approved<\/ins>/);
  assert.match(html, /data-diff-row-act="accept"/);
  assert.match(html, /data-diff-row-act="reject"/);
});

test('frontmatter tableDiff supports per-row accept and reject while preserving untouched YAML', () => {
  const oldMd = [
    '---',
    'title: "Auth Spec" # keep comment',
    'status: Draft',
    'owner: Alice',
    '---',
    '',
    '# Body',
  ].join('\n');

  const newMd = [
    '---',
    'title: "Auth Spec" # keep comment',
    'status: Approved',
    'reviewer: Bob',
    '---',
    '',
    '# Body',
  ].join('\n');

  const [entry] = computeSpecDiff(oldMd, newMd);
  assert.ok(entry?.tableDiff);

  const statusRow = entry.tableDiff.rows.find((r) => r.key === 'status')!;
  const ownerRow = entry.tableDiff.rows.find((r) => r.key === 'owner')!;
  const reviewerRow = entry.tableDiff.rows.find((r) => r.key === 'reviewer')!;

  // Reject modified status -> restores Draft, keeps untouched comment and reviewer
  const rejectedStatus = rejectTableRowDiff(oldMd, newMd, entry.id, statusRow.rowIndex);
  assert.match(rejectedStatus, /title: "Auth Spec" # keep comment/);
  assert.match(rejectedStatus, /status: Draft/);
  assert.match(rejectedStatus, /reviewer: Bob/);

  // Accept added reviewer -> inserts reviewer into oldMd
  const acceptedReviewer = acceptTableRowDiff(oldMd, newMd, entry.id, reviewerRow.rowIndex);
  assert.match(acceptedReviewer, /reviewer: Bob/);
  assert.match(acceptedReviewer, /status: Draft/);

  // Accept removed owner -> removes owner from oldMd
  const acceptedOwner = acceptTableRowDiff(oldMd, newMd, entry.id, ownerRow.rowIndex);
  assert.doesNotMatch(acceptedOwner, /owner: Alice/);
  assert.match(acceptedOwner, /title: "Auth Spec" # keep comment/);

  // Reject removed owner -> restores owner into newMd
  const rejectedOwner = rejectTableRowDiff(oldMd, newMd, entry.id, ownerRow.rowIndex);
  assert.match(rejectedOwner, /owner: Alice/);
  assert.match(rejectedOwner, /status: Approved/);
});

test('added or removed frontmatter block produces tableDiff rows and supports row reject', () => {
  const oldMd = '# Body\n';
  const newMd = '---\nstatus: Draft\n---\n\n# Body\n';

  const [entry] = computeSpecDiff(oldMd, newMd);
  assert.equal(entry.status, 'added');
  assert.ok(entry.tableDiff);
  assert.equal(entry.tableDiff.rows.length, 1);
  assert.equal(entry.tableDiff.rows[0].kind, 'added');

  // Rejecting the only added frontmatter row removes the whole frontmatter block
  const rejected = rejectTableRowDiff(oldMd, newMd, entry.id, entry.tableDiff.rows[0].rowIndex);
  assert.equal(rejected.trim(), '# Body');
});


test('computeSpecDiff detects freezeRows changes in table-config comments', () => {
  const baseTable = '| ID | Rule |\n| :--- | :--- |\n| R-1 | Must keep |';
  const rows2 = `<!-- table-config: freeze=2 rows=2 -->\n${baseTable}`;
  const rows3 = `<!-- table-config: freeze=2 rows=3 -->\n${baseTable}`;
  assert.equal(computeSpecDiff(baseTable, rows2).length, 1);
  assert.equal(computeSpecDiff(rows2, rows3).length, 1);
});
