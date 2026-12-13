import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { forAllSync, type Rng } from './helpers/propTest.ts';
import type { FileTreeNode } from '../src/adapter.ts';
import {
  computeBlockRenderKey,
  reconcileContainerChildren,
  type ReconcilableContainer,
  type ReconcilableNode,
} from '../src/ui/blockReuse.ts';
import {
  createFileActivityTracker,
  UPDATING_WINDOW_MS,
} from '../src/ui/fileActivity.ts';
import {
  compactSingleChildDirs,
  filterTreeByGitChanges,
} from '../src/ui/fileTreeFilter.ts';
import {
  countReviewNotesByPath,
  formatReviewNoteParts,
  formatReviewNotesForChat,
  type ReviewNote,
} from '../src/markdown/reviewNotes.ts';
import { fuzzyScore } from '../src/search.ts';
import { mergeLineEdits } from '../src/markdown/outsideChanges.ts';

class MockNode implements ReconcilableNode {
  readonly id: string;
  parentNode: MockContainer | null = null;
  nextSibling: MockNode | null = null;

  constructor(id: string) {
    this.id = id;
  }
}

class MockContainer implements ReconcilableContainer<MockNode> {
  readonly childNodes: MockNode[] = [];

  get firstChild(): MockNode | null {
    return this.childNodes[0] ?? null;
  }

  private sync(): void {
    for (let i = 0; i < this.childNodes.length; i++) {
      this.childNodes[i].nextSibling = this.childNodes[i + 1] ?? null;
    }
  }

  appendChild(node: MockNode): MockNode {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    this.sync();
    return node;
  }

  insertBefore(node: MockNode, ref: MockNode | null): MockNode {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    if (!ref) {
      this.childNodes.push(node);
    } else {
      const idx = this.childNodes.indexOf(ref);
      this.childNodes.splice(idx < 0 ? this.childNodes.length : idx, 0, node);
    }
    this.sync();
    return node;
  }

  removeChild(node: MockNode): MockNode {
    const idx = this.childNodes.indexOf(node);
    if (idx < 0) throw new Error(`Missing child ${node.id}`);
    this.childNodes.splice(idx, 1);
    node.parentNode = null;
    node.nextSibling = null;
    this.sync();
    return node;
  }
}

function countLeaves(nodes: readonly FileTreeNode[]): number {
  let n = 0;
  for (const node of nodes) {
    if (node.kind === 'file') n++;
    else if (node.children) n += countLeaves(node.children);
  }
  return n;
}

function collectLeafPaths(nodes: readonly FileTreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.kind === 'file') out.push(node.path);
    else if (node.children) collectLeafPaths(node.children, out);
  }
  return out;
}

function genFileTree(rng: Rng): FileTreeNode[] {
  const dirA = rng.word(3, 6);
  const dirB = rng.word(3, 6);
  const sym = rng.word(3, 6);
  return [
    {
      name: dirA,
      path: dirA,
      kind: 'dir',
      children: [
        {
          name: dirB,
          path: `${dirA}/${dirB}`,
          kind: 'dir',
          children: Array.from({ length: rng.int(1, 3) }, (_, i) => ({
            name: `f${i}.md`,
            path: `${dirA}/${dirB}/f${i}.md`,
            kind: 'file' as const,
          })),
        },
      ],
    },
    {
      name: `sym-${sym}`,
      path: `sym-${sym}`,
      kind: 'dir',
      symlink: true,
      children: [
        {
          name: 'inner',
          path: `sym-${sym}/inner`,
          kind: 'dir',
          children: [{ name: 'leaf.md', path: `sym-${sym}/inner/leaf.md`, kind: 'file' }],
        },
      ],
    },
    { name: 'root.md', path: 'root.md', kind: 'file' },
  ];
}

describe('Property tests: UI reuse, file activity, tree filters, citations, search, and merges (PRs #143, #180, #203, #220, #221)', () => {
  it('keeps computeBlockRenderKey shift-invariant and reconciles arbitrary child sequences', () => {
    forAllSync(
      'block-reuse-and-reconcile',
      { seed: 7143, runs: 80 },
      (rng) => {
        const shift = rng.int(1, 100);
        const startLine = rng.int(1, 50);
        const span = rng.int(0, 10);
        const pool = Array.from({ length: rng.int(4, 9) }, (_, i) => new MockNode(`n${i}`));
        const initial = rng.shuffle(pool).slice(0, rng.int(1, pool.length));
        const next = rng.shuffle(pool).slice(0, rng.int(0, pool.length));
        return { shift, startLine, span, raw: rng.safeText(2, 6), initial, next };
      },
      ({ shift, startLine, span, raw, initial, next }) => {
        const baseKey = computeBlockRenderKey({
          id: 'b1',
          type: 'paragraph',
          raw,
          startLine,
          endLine: startLine + span,
          isCollapsed: false,
          hasDiff: false,
          isEditing: false,
        });
        const shiftedKey = computeBlockRenderKey({
          id: 'b1',
          type: 'paragraph',
          raw,
          startLine: startLine + shift,
          endLine: startLine + span + shift,
          isCollapsed: false,
          hasDiff: false,
          isEditing: false,
        });
        assert.equal(baseKey, shiftedKey);

        const changedKey = computeBlockRenderKey({
          id: 'b1',
          type: 'paragraph',
          raw: `${raw}!`,
          startLine,
          endLine: startLine + span,
          isCollapsed: false,
          hasDiff: false,
          isEditing: false,
        });
        assert.notEqual(baseKey, changedKey);

        const container = new MockContainer();
        for (const node of initial) container.appendChild(node);
        reconcileContainerChildren(container, initial, next);

        assert.deepEqual(container.childNodes, next);
        const nextSet = new Set(next);
        for (const old of initial) {
          assert.equal(old.parentNode, nextSet.has(old) ? container : null);
        }
        for (const n of next) {
          assert.equal(n.parentNode, container);
        }
      }
    );
  });

  it('tracks burst writes, delete-then-create cycles, and maxPaths eviction cleanly', () => {
    forAllSync(
      'file-activity-tracker',
      { seed: 7203, runs: 80 },
      (rng) => {
        const maxPaths = rng.int(3, 6);
        const extraPaths = Array.from({ length: maxPaths + 8 }, (_, i) => `docs/f_${i}_${rng.word(2, 4)}.md`);
        const dt = rng.int(10, UPDATING_WINDOW_MS - 10);
        return { maxPaths, extraPaths, dt };
      },
      ({ maxPaths, extraPaths, dt }) => {
        let now = 1000;
        const tracker = createFileActivityTracker(() => now, maxPaths);

        // Delete then create within window reports 'changed' rather than 'deleted'.
        tracker.record('docs/recreated.md', '', 'deleted');
        now += Math.min(500, dt);
        tracker.record('docs/recreated.md', '', 'created');
        assert.equal(tracker.stateOf('docs/recreated.md')?.kind, 'changed');
        assert.equal(tracker.deletedPaths().includes('docs/recreated.md'), false);

        tracker.record('docs/burst.md', 'docs/burst.md', 'changed');
        now += dt;
        tracker.record('docs/burst.md', 'docs/burst.md', 'changed');
        assert.equal(tracker.isUpdating('docs/burst.md'), true);
        now += UPDATING_WINDOW_MS;
        assert.equal(tracker.stateOf('docs/burst.md'), null);

        for (const p of extraPaths) {
          now += 10;
          tracker.record(p, '', 'created');
        }
        const remainingCount = extraPaths.filter((p) => tracker.stateOf(p) !== null).length;
        assert.ok(remainingCount <= maxPaths);
      }
    );
  });

  it('keeps git filter idempotent and compacts single-child directories without merging symlinks', () => {
    forAllSync(
      'file-tree-filter-and-compact',
      { seed: 7180, runs: 80 },
      (rng) => {
        const tree = genFileTree(rng);
        const allLeaves = collectLeafPaths(tree);
        const changed = new Set(allLeaves.filter(() => rng.bool(0.5)));
        return { tree, changed };
      },
      ({ tree, changed }) => {
        const filtered1 = filterTreeByGitChanges(tree, changed);
        const filtered2 = filterTreeByGitChanges(filtered1, changed);
        assert.deepEqual(filtered2, filtered1);

        const keptLeaves = collectLeafPaths(filtered1);
        for (const p of keptLeaves) assert.equal(changed.has(p), true);
        assert.equal(keptLeaves.length, changed.size);

        const compacted1 = compactSingleChildDirs(tree);
        const compacted2 = compactSingleChildDirs(compacted1);
        assert.deepEqual(compacted2, compacted1);
        assert.equal(countLeaves(compacted1), countLeaves(tree));

        const symNode = compacted1.find((n) => n.symlink === true);
        assert.ok(symNode);
        assert.equal(symNode.name.includes('/'), false);
      }
    );
  });

  it('groups review notes consistently across path separators and header/item splits', () => {
    forAllSync(
      'review-notes-grouping-and-parts',
      { seed: 7220, runs: 80 },
      (rng) => {
        const count = rng.int(1, 6);
        const paths = ['specs/auth.md', 'specs\\auth.md', 'specs/pay.md'];
        const notes: ReviewNote[] = Array.from({ length: count }, (_, i) => ({
          id: `note-${i}`,
          path: rng.pick(paths),
          kind: rng.bool(0.5) ? 'text' : 'file',
          startLine: i + 1,
          endLine: i + 2,
          snippet: rng.bool(0.5) ? `Snippet ${rng.word(3, 7)}` : '',
          comment: `Comment ${rng.word(3, 7)}`,
        }));
        return notes;
      },
      (notes) => {
        const counts = countReviewNotesByPath(notes);
        let total = 0;
        for (const v of counts.values()) total += v;
        assert.equal(total, notes.length);
        for (const k of counts.keys()) assert.equal(k.includes('\\'), false);

        const parts = formatReviewNoteParts(notes);
        assert.deepEqual(
          parts.items.map((i) => i.id).sort(),
          notes.map((n) => n.id).sort()
        );
        const byId = new Map(notes.map((n) => [n.id, n.path.replace(/\\/g, '/')]));
        const seenPaths = new Set<string>();
        let prevPath = '';
        for (const item of parts.items) {
          const p = byId.get(item.id)!;
          if (p !== prevPath) {
            assert.equal(seenPaths.has(p), false);
            seenPaths.add(p);
            prevPath = p;
          }
        }
        assert.equal(
          formatReviewNotesForChat(notes),
          [parts.header, ...parts.items.map((i) => i.text)].join('\n\n')
        );
      }
    );
  });

  it('produces valid ascending subsequence indices in fuzzyScore and symmetric non-overlapping line merges', () => {
    forAllSync(
      'fuzzy-score-and-line-merge',
      { seed: 7500, runs: 80 },
      (rng) => {
        const segs = rng.array(2, 4, () => rng.word(3, 7));
        const target = `${segs.join('/')}.md`;
        const subChars = Array.from(segs[segs.length - 1]).filter(() => rng.bool(0.6));
        const query = subChars.length > 0 ? subChars.join('') : segs[0].slice(0, 2);

        const lines = Array.from({ length: 7 }, (_, i) => `line_${i}_${rng.word(3, 6)}`);
        return { target, query, lines, wA: rng.word(3, 6), wB: rng.word(3, 6) };
      },
      ({ target, query, lines, wA, wB }) => {
        const emptyRes = fuzzyScore('   ', target);
        assert.deepEqual(emptyRes, { score: 0, indices: [] });

        const match = fuzzyScore(query, target);
        assert.ok(match);
        const m = match;
        assert.equal(m.indices.length, query.length);
        for (let i = 0; i < m.indices.length; i++) {
          const idx: number = m.indices[i];
          assert.ok(idx >= 0 && idx < target.length);
          if (i > 0) assert.ok(idx > m.indices[i - 1]);
          assert.equal(target[idx].toLowerCase(), query[i].toLowerCase());
        }

        const base = lines.join('\n');
        const ours = lines.map((l, i) => (i === 0 ? `ours_${wA}` : l)).join('\n');
        const theirs = lines.map((l, i) => (i === 6 ? `theirs_${wB}` : l)).join('\n');

        assert.equal(mergeLineEdits(base, base, theirs), theirs);
        assert.equal(mergeLineEdits(base, ours, base), ours);
        const ab = mergeLineEdits(base, ours, theirs);
        const ba = mergeLineEdits(base, theirs, ours);
        assert.ok(ab !== null);
        assert.equal(ab, ba);
        assert.ok(ab.includes(`ours_${wA}`));
        assert.ok(ab.includes(`theirs_${wB}`));
      }
    );
  });
});
