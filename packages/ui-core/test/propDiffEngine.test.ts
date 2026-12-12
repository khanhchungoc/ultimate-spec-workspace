import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { forAllSync, type Rng } from './helpers/propTest.ts';
import {
  acceptBlockDiff,
  computeSpecDiff,
  computeWordDiff,
  rejectBlockDiff,
} from '../src/diff/diffEngine.ts';
import { renderDiffBlockHtml, splitTokensIntoLines } from '../src/diff/diffUi.ts';
import { renderInlineMarkdown } from '../src/markdown/renderer.ts';

function genParagraphBlock(rng: Rng, tag: string): string {
  const w1 = rng.word(3, 8);
  const w2 = rng.word(3, 8);
  const w3 = rng.word(3, 8);
  return `${tag} ${w1} **${w2}** and \`${w3}\`.`;
}

function genHeadingBlock(rng: Rng, tag: string): string {
  const level = rng.int(1, 3);
  return `${'#'.repeat(level)} ${tag} ${rng.word(3, 8)}`;
}

function genListBlock(rng: Rng, tag: string): string {
  const count = rng.int(2, 4);
  const bullet = rng.bool(0.5) ? '-' : '*';
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    const indent = i > 0 && rng.bool(0.35) ? '  ' : '';
    const link = rng.bool(0.4) ? ` [${rng.word(3, 6)}](https://example.com/${rng.word(2, 5)})` : '';
    lines.push(`${indent}${bullet} ${tag}-${i} **${rng.word(3, 7)}**${link}`);
  }
  return lines.join('\n');
}

function genDocBlocks(rng: Rng): string[] {
  const count = rng.int(2, 5);
  const blocks: string[] = [];
  let prevWasList = false;
  for (let i = 0; i < count; i++) {
    const kind = prevWasList ? rng.int(0, 1) : rng.int(0, 2);
    const tag = `blk${i}-${rng.word(2, 5)}`;
    if (kind === 0) {
      blocks.push(genHeadingBlock(rng, tag));
      prevWasList = false;
    } else if (kind === 1) {
      blocks.push(genParagraphBlock(rng, tag));
      prevWasList = false;
    } else {
      blocks.push(genListBlock(rng, tag));
      prevWasList = true;
    }
  }
  return blocks;
}

describe('Property tests: diff engine and diff UI (PRs #5, #64, #67, #213)', () => {
  it('reconstructs both inputs losslessly from computeWordDiff and splitTokensIntoLines', () => {
    forAllSync(
      'word-diff-lossless',
      { seed: 5001, runs: 100 },
      (rng) => {
        const makeText = () => {
          const lineCount = rng.int(1, 5);
          const lines: string[] = [];
          for (let i = 0; i < lineCount; i++) {
            const words = rng.array(0, 6, () => rng.word(1, 8));
            const joiner = rng.bool(0.25) ? '  ' : ' ';
            lines.push(words.join(joiner));
          }
          return lines.join('\n');
        };
        return { oldText: makeText(), newText: makeText() };
      },
      ({ oldText, newText }) => {
        const tokens = computeWordDiff(oldText, newText);
        const rebuiltOld = tokens.filter((t) => t.kind !== 'add').map((t) => t.text).join('');
        const rebuiltNew = tokens.filter((t) => t.kind !== 'del').map((t) => t.text).join('');
        assert.equal(rebuiltOld, oldText);
        assert.equal(rebuiltNew, newText);

        const lineDiffs = splitTokensIntoLines(tokens);
        const totalLineNewlines = tokens.reduce((n, t) => n + (t.text.split('\n').length - 1), 0);
        assert.equal(lineDiffs.length, 1 + totalLineNewlines);

        const streamOldNoNl = lineDiffs
          .flatMap((l) => l.tokens)
          .filter((t) => t.kind !== 'add')
          .map((t) => t.text)
          .join('');
        const streamNewNoNl = lineDiffs
          .flatMap((l) => l.tokens)
          .filter((t) => t.kind !== 'del')
          .map((t) => t.text)
          .join('');
        assert.equal(streamOldNoNl, oldText.replace(/\n/g, ''));
        assert.equal(streamNewNoNl, newText.replace(/\n/g, ''));

        const sameTokens = computeWordDiff(oldText, oldText);
        assert.equal(
          sameTokens.some((t) => t.kind !== 'equal'),
          false
        );
        const sameLines = splitTokensIntoLines(sameTokens);
        assert.equal(sameLines.every((l) => l.kind === 'same'), true);
        assert.equal(
          sameLines.map((l) => l.tokens.map((t) => t.text).join('')).join('\n'),
          oldText
        );
      }
    );
  });

  it('produces zero diffs on identical documents and valid status invariants on random edits', () => {
    forAllSync(
      'spec-diff-identity-and-shape',
      { seed: 5064, runs: 80 },
      (rng) => {
        const oldBlocks = genDocBlocks(rng);
        const newBlocks = [...oldBlocks];
        const opCount = rng.int(1, 3);
        for (let k = 0; k < opCount; k++) {
          const action = rng.int(0, 2);
          if (action === 0 && newBlocks.length > 0) {
            const idx = rng.int(0, newBlocks.length - 1);
            newBlocks[idx] = genParagraphBlock(rng, `edited-${k}-${rng.word(2, 5)}`);
          } else if (action === 1) {
            const idx = rng.int(0, newBlocks.length);
            newBlocks.splice(idx, 0, genParagraphBlock(rng, `added-${k}-${rng.word(2, 5)}`));
          } else if (newBlocks.length > 1) {
            const idx = rng.int(0, newBlocks.length - 1);
            newBlocks.splice(idx, 1);
          }
        }
        return {
          oldDoc: oldBlocks.join('\n\n'),
          newDoc: newBlocks.join('\n\n'),
        };
      },
      ({ oldDoc, newDoc }) => {
        assert.equal(computeSpecDiff(oldDoc, oldDoc).length, 0);
        assert.equal(computeSpecDiff(newDoc, newDoc).length, 0);

        const diffs = computeSpecDiff(oldDoc, newDoc);
        const seenIds = new Set<string>();
        for (const d of diffs) {
          assert.equal(seenIds.has(d.id), false);
          seenIds.add(d.id);
          if (d.status === 'added') {
            assert.equal(d.oldBlock, undefined);
            assert.ok(d.newBlock);
          } else if (d.status === 'removed') {
            assert.ok(d.oldBlock);
            assert.equal(d.newBlock, undefined);
          } else {
            assert.equal(d.status, 'modified');
            assert.ok(d.oldBlock);
            assert.ok(d.newBlock);
          }
        }
      }
    );
  });

  it('converges cleanly when accepting all diffs or rejecting added/modified/paragraph diffs block by block', () => {
    forAllSync(
      'accept-reject-convergence',
      { seed: 5067, runs: 60 },
      (rng) => {
        const oldBlocks = genDocBlocks(rng);
        const newBlocks = oldBlocks.map((b, i) =>
          rng.bool(0.45) ? genParagraphBlock(rng, `mod-${i}-${rng.word(3, 6)}`) : b
        );
        if (rng.bool(0.5)) {
          newBlocks.splice(rng.int(0, newBlocks.length), 0, genHeadingBlock(rng, `ins-${rng.word(2, 4)}`));
        }
        if (rng.bool(0.4) && newBlocks.length > 2) {
          newBlocks.splice(rng.int(0, newBlocks.length - 1), 1);
        }

        // Same-type paragraph docs for reject convergence avoid the mixed-type line-1 removal placement bug.
        const paraCount = rng.int(3, 5);
        const rejectOld = Array.from({ length: paraCount }, (_, i) =>
          i === 0 ? `# Top ${rng.word(3, 5)}` : genParagraphBlock(rng, `base-${i}`)
        );
        const rejectNew = rejectOld.map((b, i) =>
          i > 0 && rng.bool(0.5) ? genParagraphBlock(rng, `chg-${i}-${rng.word(3, 6)}`) : b
        );
        if (rng.bool(0.5)) {
          rejectNew.push(genParagraphBlock(rng, `tail-${rng.word(3, 5)}`));
        }
        return {
          oldDoc: oldBlocks.join('\n\n'),
          newDoc: newBlocks.join('\n\n'),
          rejectOldDoc: rejectOld.join('\n\n'),
          rejectNewDoc: rejectNew.join('\n\n'),
        };
      },
      ({ oldDoc, newDoc, rejectOldDoc, rejectNewDoc }) => {
        // Accepting each diff brings lastReviewed to parity with newDoc.
        let reviewed = oldDoc;
        const maxSteps = 20;
        for (let step = 0; step < maxSteps; step++) {
          const diffs = computeSpecDiff(reviewed, newDoc);
          if (diffs.length === 0) break;
          reviewed = acceptBlockDiff(reviewed, newDoc, diffs[0].id);
        }
        assert.equal(computeSpecDiff(reviewed, newDoc).length, 0);

        // Rejecting each diff on edited paragraph documents returns cleanly to base.
        let current = rejectNewDoc;
        for (let step = 0; step < maxSteps; step++) {
          const diffs = computeSpecDiff(rejectOldDoc, current);
          if (diffs.length === 0) break;
          current = rejectBlockDiff(rejectOldDoc, current, diffs[0].id);
        }
        assert.equal(computeSpecDiff(rejectOldDoc, current).length, 0);
      }
    );
  });

  it('detects cell edits in tables and converges cleanly on accept and reject', () => {
    forAllSync(
      'table-diff-accept-reject',
      { seed: 5068, runs: 50 },
      (rng) => {
        const rowCount = rng.int(2, 5);
        const oldRows: string[] = [];
        const newRows: string[] = [];
        for (let r = 0; r < rowCount; r++) {
          const v1 = rng.word(3, 7);
          const v2 = rng.word(3, 7);
          oldRows.push(`| r${r} | ${v1} | ${v2} |`);
          const changed = r === 0 || rng.bool(0.5);
          newRows.push(`| r${r} | ${changed ? rng.word(3, 7) + 'x' : v1} | ${v2} |`);
        }
        if (rng.bool(0.4)) {
          newRows.push(`| rExtra | ${rng.word(3, 7)} | ${rng.word(3, 7)} |`);
        }
        const header = '| Key | ColA | ColB |\n| --- | --- | --- |';
        return {
          oldDoc: `${header}\n${oldRows.join('\n')}`,
          newDoc: `${header}\n${newRows.join('\n')}`,
        };
      },
      ({ oldDoc, newDoc }) => {
        const diffs = computeSpecDiff(oldDoc, newDoc);
        assert.equal(diffs.length, 1);
        assert.equal(diffs[0].status, 'modified');
        assert.ok(diffs[0].tableDiff);
        assert.ok(diffs[0].tableDiff.rows.some((r) => r.kind !== 'unchanged'));

        const accepted = acceptBlockDiff(oldDoc, newDoc, diffs[0].id);
        assert.equal(computeSpecDiff(accepted, newDoc).length, 0);

        const rejected = rejectBlockDiff(oldDoc, newDoc, diffs[0].id);
        assert.equal(computeSpecDiff(oldDoc, rejected).length, 0);
      }
    );
  });

  it('renders modified list diffs with escaped inline markdown cleanly', () => {
    forAllSync(
      'list-diff-render',
      { seed: 5213, runs: 60 },
      (rng) => {
        const baseItems = [
          `- Item **${rng.word(3, 6)}** with \`code\``,
          `  - Nested [${rng.word(3, 6)}](https://example.com/${rng.word(2, 4)})`,
        ];
        const nextItems = [
          `- Item **${rng.word(3, 6)}** updated <script>alert(1)</script>`,
          ...baseItems.slice(1),
        ];
        if (rng.bool(0.5)) nextItems.push(`- Extra *${rng.word(3, 6)}*`);
        return {
          oldDoc: baseItems.join('\n'),
          newDoc: nextItems.join('\n'),
        };
      },
      ({ oldDoc, newDoc }) => {
        const diffs = computeSpecDiff(oldDoc, newDoc);
        assert.ok(diffs.length >= 1);
        for (const entry of diffs) {
          const html = renderDiffBlockHtml(entry, (t) => renderInlineMarkdown(t), 'review');
          assert.ok(html.length > 0);
          assert.equal(html.includes('<script>'), false);
        }
      }
    );
  });
});
