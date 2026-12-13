import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { forAllSync, type Rng } from './helpers/propTest.ts';
import {
  parseSpecBlocks,
  replaceFencedBlockContent,
  serializeTableMarkdown,
} from '../src/markdown/parser.ts';
import { renderTableCellHtml, splitCellLines } from '../src/markdown/tableCells.ts';
import { renderInlineMarkdown } from '../src/markdown/renderer.ts';
import {
  replaceCrossBlockSelection,
  spliceMultipleBlocks,
} from '../src/markdown/crossBlockEdit.ts';
import { gherkinLinesHtml } from '../src/markdown/gherkin.ts';
import {
  parseGherkinToTable,
  parsePipeTableLines,
  serializePipeTableLines,
  serializeTableToGherkin,
} from '../src/markdown/gherkinTable.ts';
import { pruneBlankTableRows } from '../src/ui/tableEditor.ts';

function safeCellWord(rng: Rng): string {
  const base = rng.word(2, 7);
  if (rng.bool(0.25)) return `**${base}**`;
  if (rng.bool(0.25)) return `\`${base}\``;
  return base;
}

describe('Property tests: Markdown editing, tables, and Gherkin (PRs #4, #154, #159, #164, #192, #212)', () => {
  it('round-trips serialized Markdown tables through parseSpecBlocks', () => {
    forAllSync(
      'table-serialize-parse-roundtrip',
      { seed: 4004, runs: 80 },
      (rng) => {
        const cols = rng.int(2, 4);
        const rowsN = rng.int(1, 5);
        const headers = Array.from({ length: cols }, (_, c) => `Col${c}_${rng.word(2, 5)}`);
        const alignChoices: Array<'left' | 'center' | 'right' | null> = ['left', 'center', 'right', null];
        const alignments = Array.from({ length: cols }, () => rng.pick(alignChoices));
        const rows = Array.from({ length: rowsN }, (_, r) =>
          Array.from({ length: cols }, (_, c) => {
            if (rng.bool(0.2)) return `${safeCellWord(rng)}<br>${rng.word(2, 5)}`;
            return `r${r}c${c}_${safeCellWord(rng)}`;
          })
        );
        return { headers, alignments, rows };
      },
      ({ headers, alignments, rows }) => {
        const md = serializeTableMarkdown(headers, alignments, rows);
        const blocks = parseSpecBlocks(md);
        assert.equal(blocks.length, 1);
        assert.equal(blocks[0].type, 'table');
        assert.ok(blocks[0].table);
        assert.deepEqual(blocks[0].table.headers, headers);
        // serializeTableMarkdown emits `:---` for `null` alignments, parsing back as `'left'`.
        assert.deepEqual(
          blocks[0].table.alignments,
          alignments.map((a) => a ?? 'left')
        );
        assert.equal(blocks[0].table.rows.length, rows.length);
      }
    );
  });

  it('prunes trailing/blank rows idempotently while keeping non-blank rows in order and at least one row', () => {
    forAllSync(
      'prune-blank-table-rows',
      { seed: 4154, runs: 100 },
      (rng) => {
        const cols = rng.int(2, 4);
        const rowCount = rng.int(1, 7);
        const rows: string[][] = [];
        for (let r = 0; r < rowCount; r++) {
          const isBlank = rng.bool(0.4);
          rows.push(
            Array.from({ length: cols }, () =>
              isBlank ? (rng.bool(0.5) ? '' : '   ') : rng.bool(0.7) ? rng.word(2, 6) : ''
            )
          );
        }
        return rows;
      },
      (rows) => {
        const pruned = pruneBlankTableRows(rows);
        assert.deepEqual(pruneBlankTableRows(pruned), pruned);
        const expectedNonBlank = rows.filter((r) => r.some((c) => c.trim().length > 0));
        if (expectedNonBlank.length === 0) {
          assert.equal(pruned.length, 1);
          assert.equal(
            pruned[0].every((c) => c.trim().length === 0),
            true
          );
        } else {
          const prunedNonBlank = pruned.filter((r) => r.some((c) => c.trim().length > 0));
          assert.deepEqual(prunedNonBlank, expectedNonBlank);
          const last = pruned[pruned.length - 1];
          assert.ok(last.some((c) => c.trim().length > 0));
        }
      }
    );
  });

  it('replaces fenced code block content accurately and updates endLine cleanly', () => {
    forAllSync(
      'replace-fenced-block',
      { seed: 4192, runs: 80 },
      (rng) => {
        const prefix = `# ${rng.word(3, 7)}\n\n${rng.safeText(3, 7)}`;
        const useTilde = rng.bool(0.4);
        const fence = useTilde ? '~~~' : '```';
        const lang = rng.pick(['mermaid', 'ts', 'gherkin']);
        const initBody = Array.from({ length: rng.int(1, 4) }, (_, i) => `line_${i}_${rng.word(3, 6)}`).join('\n');
        const nextBody = Array.from({ length: rng.int(1, 5) }, (_, i) => `next_${i}_${rng.word(3, 7)}`).join('\n');
        const suffix = `## After_${rng.word(2, 5)}\n\n${rng.safeText(3, 6)}`;
        const doc = `${prefix}\n\n${fence}${lang}\n${initBody}\n${fence}\n\n${suffix}`;
        return { doc, nextBody };
      },
      ({ doc, nextBody }) => {
        const blocksBefore = parseSpecBlocks(doc);
        const fenceIdx = blocksBefore.findIndex((b) => b.type === 'code' || b.type === 'diagram');
        assert.ok(fenceIdx >= 0);
        const target = blocksBefore[fenceIdx];
        const res = replaceFencedBlockContent(doc, target.startLine, target.endLine, nextBody);
        const blocksAfter = parseSpecBlocks(res.text);
        assert.equal(blocksAfter.length, blocksBefore.length);
        assert.equal(blocksAfter[fenceIdx].endLine, res.endLine);
        assert.equal(blocksAfter[fenceIdx].value, nextBody);
        assert.equal(blocksAfter[0].raw, blocksBefore[0].raw);
        assert.equal(blocksAfter[blocksAfter.length - 1].raw, blocksBefore[blocksBefore.length - 1].raw);
      }
    );
  });

  it('keeps backtick-protected <br> intact in splitCellLines and escapes HTML in renderTableCellHtml', () => {
    forAllSync(
      'table-cell-br-split-and-escape',
      { seed: 4159, runs: 100 },
      (rng) => {
        const partCount = rng.int(1, 3);
        const expectedParts: string[] = [];
        for (let i = 0; i < partCount; i++) {
          const piece = rng.bool(0.4)
            ? `\`${rng.word(2, 5)}<br>${rng.word(2, 5)}\``
            : `${rng.word(3, 6)} <script>x</script>`;
          expectedParts.push(piece);
        }
        return { cell: expectedParts.join('<br>'), expectedParts };
      },
      ({ cell, expectedParts }) => {
        const lines = splitCellLines(cell);
        assert.deepEqual(lines, expectedParts);
        const html = renderTableCellHtml(cell, (t) => renderInlineMarkdown(t, false));
        assert.equal(html.includes('<script>'), false);
        assert.ok(html.length > 0);
      }
    );
  });

  it('maintains valid contiguous blocks across replaceCrossBlockSelection and spliceMultipleBlocks', () => {
    forAllSync(
      'cross-block-replace-and-splice',
      { seed: 4164, runs: 80 },
      (rng) => {
        const count = rng.int(3, 5);
        const blocks = Array.from({ length: count }, (_, i) =>
          i === 0 ? `# H_${rng.word(3, 6)}` : `Para_${i} ${rng.safeText(3, 6)}`
        );
        const doc = blocks.join('\n\n');
        const parsed = parseSpecBlocks(doc);
        const startIdx = rng.int(0, parsed.length - 2);
        const endIdx = rng.int(startIdx + 1, parsed.length - 1);
        const partial = rng.bool(0.5);
        return { doc, parsed, startIdx, endIdx, partial, word: rng.word(3, 7) };
      },
      ({ doc, parsed, startIdx, endIdx, partial, word }) => {
        const res = replaceCrossBlockSelection(
          doc,
          parsed,
          partial
            ? { blockIdx: startIdx, hasSurvivingContent: true, survivingMarkdown: `Head_${word}` }
            : { blockIdx: startIdx, hasSurvivingContent: false, survivingMarkdown: '' },
          partial
            ? { blockIdx: endIdx, hasSurvivingContent: true, survivingMarkdown: `Tail_${word}` }
            : { blockIdx: endIdx, hasSurvivingContent: false, survivingMarkdown: '' },
          partial ? '_ins_' : ''
        );
        assert.equal(res.text.startsWith('\n'), false);
        assert.equal(res.text.endsWith('\n'), false);
        assert.equal(/\n{3,}/.test(res.text), false);

        const nextBlocks = parseSpecBlocks(res.text);
        for (let i = 0; i < nextBlocks.length; i++) {
          assert.ok(nextBlocks[i].startLine <= nextBlocks[i].endLine);
          if (i > 0) assert.ok(nextBlocks[i].startLine > nextBlocks[i - 1].endLine);
        }

        // Non-overlapping multi-block splice gives identical output regardless of edit input order.
        const first = parsed[0];
        const last = parsed[parsed.length - 1];
        const editA = { startLine: first.startLine, endLine: first.endLine, replacement: `# New_${word}` };
        const editB = { startLine: last.startLine, endLine: last.endLine, replacement: `End_${word}` };
        const splicedFwd = spliceMultipleBlocks(doc, [editA, editB]);
        const splicedRev = spliceMultipleBlocks(doc, [editB, editA]);
        assert.equal(splicedFwd, splicedRev);
        assert.ok(splicedFwd.includes(`# New_${word}`));
        assert.ok(splicedFwd.includes(`End_${word}`));
      }
    );
  });

  it('round-trips Gherkin pipe tables and structured Feature/Scenario tables safely', () => {
    forAllSync(
      'gherkin-table-roundtrip-and-xss',
      { seed: 4212, runs: 60 },
      (rng) => {
        const scenCount = rng.int(1, 3);
        const lines: string[] = [`Feature: ${rng.word(3, 7)}`, ''];
        const hasNested = rng.bool(0.5);
        for (let i = 0; i < scenCount; i++) {
          lines.push(`Scenario: Case_${i}_${rng.word(3, 6)}`);
          lines.push(`  Given ${rng.word(3, 6)} is ready`);
          if (i === 0 && hasNested) {
            lines.push(`    | key | val |`);
            lines.push(`    | k_${rng.word(2, 4)} | v_${rng.word(2, 4)} |`);
          }
          lines.push(`  When action_${rng.word(3, 6)} runs`);
          lines.push(`  Then state_${rng.word(3, 6)} holds`);
          lines.push('');
        }
        const pipeTableLines = [
          `| colA | colB |`,
          `| ${rng.word(2, 5)} | ${rng.word(2, 5)} |`,
          `| ${rng.word(2, 5)} | ${rng.word(2, 5)} |`,
        ];
        return { gherkin: lines.join('\n').trimEnd(), pipeTableLines, scenCount, badWord: rng.word(2, 4) };
      },
      ({ gherkin, pipeTableLines, scenCount, badWord }) => {
        const parsedPipe = parsePipeTableLines(pipeTableLines);
        const serializedPipe = serializePipeTableLines(parsedPipe, '  ');
        const reparsedPipe = parsePipeTableLines(serializedPipe.map((l) => l.trimStart()));
        assert.deepEqual(reparsedPipe.headers, parsedPipe.headers);
        assert.deepEqual(reparsedPipe.rows, parsedPipe.rows);

        const parsedGherkin = parseGherkinToTable(gherkin);
        assert.deepEqual(parsedGherkin.table.headers, ['AC', 'Given', 'When', 'Then']);
        assert.equal(parsedGherkin.table.rows.length, scenCount);

        const updatedNested = new Map<string, typeof parsedGherkin.table>();
        for (const [id, entry] of parsedGherkin.nestedById.entries()) {
          updatedNested.set(id, entry.table);
        }
        const backToGherkin = serializeTableToGherkin(parsedGherkin, parsedGherkin.table, updatedNested);
        const reparsedGherkin = parseGherkinToTable(backToGherkin);
        assert.deepEqual(reparsedGherkin.table.headers, parsedGherkin.table.headers);
        assert.deepEqual(reparsedGherkin.table.rows, parsedGherkin.table.rows);

        const unsafe = `${gherkin}\n  And [x](javascript:alert(1)) <script>${badWord}</script>`;
        const html = gherkinLinesHtml(unsafe);
        assert.equal(html.includes('<script>'), false);
        assert.equal(html.includes('javascript:'), false);
      }
    );
  });
});
