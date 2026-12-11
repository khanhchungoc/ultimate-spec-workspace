import { getSectionLineRange, spliceBlockLines, type SpecBlock } from './parser.ts';

export interface CrossBlockBoundaryEdit {
  blockIdx: number;
  /** True when content before selection start (or after selection end) survives. */
  hasSurvivingContent: boolean;
  /** Full surviving Markdown for this block in isolation. */
  survivingMarkdown: string;
  /**
   * Surviving inline text/Markdown without block-level prefix (`## `, `> `, `- `),
   * used when merging partial start and end blocks.
   */
  survivingInline?: string;
  /**
   * Block-level prefix for the first surviving line of an end block (e.g. `## `, `> `, `- `),
   * used when inserting text at the start of a surviving end block.
   */
  survivingBlockPrefix?: string;
  /** Remaining list Markdown after the first merged item when the end block is a partial list. */
  extraListMarkdown?: string;
  /** Whether this block can merge inline with an adjacent partial block. */
  mergeable?: boolean;
  /** Visible character offset of the cut point from the start of the block's text. */
  survivingPrefixTextLen?: number;
}

export interface CrossBlockReplaceResult {
  text: string;
  openCaret: { blockStartLine: number; charOffset: number } | null;
}

function collapseExcessTrailingSpaces(md: string): string {
  // Two or more trailing spaces in Markdown trigger a hard `<br>`; keep at most one space.
  return md.replace(/[ \t]{2,}$/, ' ');
}

function isMergeableType(block: SpecBlock, boundary: CrossBlockBoundaryEdit): boolean {
  if (boundary.mergeable === false) return false;
  return (
    block.type === 'paragraph' ||
    block.type === 'heading' ||
    block.type === 'blockquote' ||
    block.type === 'list'
  );
}

function appendInsideCodeFence(fenceMd: string, insertText: string): string {
  const lines = fenceMd.replace(/\r\n/g, '\n').split('\n');
  if (lines.length < 2) return fenceMd;
  const open = lines[0];
  const close = lines[lines.length - 1];
  const body = lines.slice(1, -1).join('\n');
  return [open, `${body}${insertText}`, close].join('\n');
}

function countVisibleCharsBeforeCut(mdPrefix: string, blockType: SpecBlock['type']): number {
  if (blockType === 'heading') {
    return mdPrefix.replace(/^#{1,6}[ \t]+/, '').length;
  }
  return mdPrefix.length;
}

/**
 * Computes the updated Markdown text and optional post-edit caret placement after
 * deleting or replacing a selection spanning `start.blockIdx .. end.blockIdx`.
 */
export function replaceCrossBlockSelection(
  originalText: string,
  blocks: SpecBlock[],
  start: CrossBlockBoundaryEdit,
  end: CrossBlockBoundaryEdit,
  insertText = '',
  splitAtInsert = false,
  insertAsBlocks = false
): CrossBlockReplaceResult {
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
  const ordered = start.blockIdx <= end.blockIdx ? { s: start, e: end } : { s: end, e: start };
  const firstIdx = ordered.s.blockIdx;
  const lastIdx = ordered.e.blockIdx;
  const startBlock = blocks[firstIdx];
  const endBlock = blocks[lastIdx];
  if (!startBlock || !endBlock) {
    return { text: originalText, openCaret: null };
  }

  const startLine =
    startBlock.type === 'table' && !ordered.s.hasSurvivingContent
      ? getSectionLineRange(blocks, firstIdx).startLine
      : startBlock.startLine;
  const endLine = endBlock.endLine;

  const lines = originalText.split(/\r?\n/);
  const startArrIdx = Math.max(0, startLine - 1);
  const endArrExclusive = Math.min(lines.length, endLine);
  const beforeLines = lines.slice(0, startArrIdx);
  const afterLines = lines.slice(endArrExclusive);
  const normalizedInsert = insertText.replace(/\r\n?/g, '\n');

  const finalize = (
    repLines: string[] | null,
    openCaret: { blockStartLine: number; charOffset: number } | null
  ): CrossBlockReplaceResult => {
    if (!repLines || repLines.length === 0) {
      const nextBefore = [...beforeLines];
      const nextAfter = [...afterLines];
      if (nextBefore.length === 0) {
        while (nextAfter.length > 0 && nextAfter[0].trim() === '') nextAfter.shift();
      } else if (nextAfter.length === 0) {
        while (nextBefore.length > 0 && nextBefore[nextBefore.length - 1].trim() === '') nextBefore.pop();
      } else if (
        nextBefore[nextBefore.length - 1].trim() === '' &&
        nextAfter[0].trim() === ''
      ) {
        nextAfter.shift();
      }
      return { text: [...nextBefore, ...nextAfter].join(eol), openCaret: null };
    }
    return {
      text: [...beforeLines, ...repLines, ...afterLines].join(eol),
      openCaret,
    };
  };

  const s = ordered.s;
  const e = ordered.e;

  // Case 1: Both ends fully deleted
  if (!s.hasSurvivingContent && !e.hasSurvivingContent) {
    if (!normalizedInsert && !splitAtInsert) {
      return finalize(null, null);
    }
    if (!normalizedInsert && splitAtInsert) {
      return finalize(null, null);
    }
    const repLines = normalizedInsert.split('\n');
    const lastLineOffset = repLines.length - 1;
    return finalize(repLines, {
      blockStartLine: startLine + lastLineOffset,
      charOffset: repLines[lastLineOffset]?.length ?? 0,
    });
  }

  // Case 2: Only start block has surviving prefix
  if (s.hasSurvivingContent && !e.hasSurvivingContent) {
    if (startBlock.type === 'code') {
      const nextCode = splitAtInsert
        ? appendInsideCodeFence(s.survivingMarkdown, '\n')
        : normalizedInsert
          ? appendInsideCodeFence(s.survivingMarkdown, normalizedInsert)
          : s.survivingMarkdown;
      return finalize(nextCode.split('\n'), null);
    }

    if (startBlock.type === 'table') {
      const tableLines = s.survivingMarkdown.trimEnd().split('\n');
      if (splitAtInsert || !normalizedInsert) {
        return finalize(tableLines, null);
      }
      const insertLines = normalizedInsert.trim().split('\n');
      const repLines =
        insertLines.length > 0 && insertLines[0] !== ''
          ? [...tableLines, '', ...insertLines]
          : tableLines;
      return finalize(repLines, {
        blockStartLine: startLine + repLines.length - 1,
        charOffset: insertLines[insertLines.length - 1]?.length ?? 0,
      });
    }

    if (splitAtInsert) {
      const trimmed = s.survivingMarkdown.trimEnd();
      const repLines = trimmed ? trimmed.split('\n') : [];
      const charOffset =
        s.survivingPrefixTextLen ?? countVisibleCharsBeforeCut(trimmed, startBlock.type);
      return finalize(repLines, { blockStartLine: startLine, charOffset });
    }

    if (!normalizedInsert) {
      const cleaned = collapseExcessTrailingSpaces(s.survivingMarkdown);
      const charOffset =
        s.survivingPrefixTextLen ?? countVisibleCharsBeforeCut(cleaned, startBlock.type);
      return finalize(cleaned.split('\n'), { blockStartLine: startLine, charOffset });
    }

    if (insertAsBlocks) {
      const startPartLines = s.survivingMarkdown.trimEnd().split('\n');
      const insertLines = normalizedInsert.trim().split('\n');
      const repLines = [...startPartLines, '', ...insertLines];
      return finalize(repLines, {
        blockStartLine: startLine + repLines.length - 1,
        charOffset: insertLines[insertLines.length - 1]?.length ?? 0,
      });
    }

    if (!normalizedInsert.includes('\n')) {
      const combined = `${s.survivingMarkdown}${normalizedInsert}`;
      const baseOffset =
        s.survivingPrefixTextLen ?? countVisibleCharsBeforeCut(s.survivingMarkdown, startBlock.type);
      return finalize(combined.split('\n'), {
        blockStartLine: startLine,
        charOffset: baseOffset + normalizedInsert.length,
      });
    }

    const insertLines = normalizedInsert.split('\n');
    const firstCombined = `${s.survivingMarkdown}${insertLines[0]}`;
    const rest = insertLines.slice(1);
    const repLines = [firstCombined, ...rest];
    return finalize(repLines, {
      blockStartLine: startLine + repLines.length - 1,
      charOffset: rest[rest.length - 1]?.length ?? 0,
    });
  }

  // Case 3: Only end block has surviving suffix
  if (!s.hasSurvivingContent && e.hasSurvivingContent) {
    if (!normalizedInsert) {
      return finalize(e.survivingMarkdown.split('\n'), {
        blockStartLine: startLine,
        charOffset: 0,
      });
    }

    if (
      !splitAtInsert &&
      !insertAsBlocks &&
      !normalizedInsert.includes('\n') &&
      endBlock.type !== 'code' &&
      e.survivingInline !== undefined
    ) {
      const prefix = e.survivingBlockPrefix ?? '';
      const firstLine = `${prefix}${normalizedInsert}${e.survivingInline}`;
      const extra = e.extraListMarkdown ? e.extraListMarkdown.split('\n') : [];
      const repLines = [firstLine, ...extra];
      return finalize(repLines, {
        blockStartLine: startLine,
        charOffset: normalizedInsert.length,
      });
    }

    const insertLines = splitAtInsert ? [] : (insertAsBlocks ? normalizedInsert.trim() : normalizedInsert).split('\n');
    const endLines = e.survivingMarkdown.split('\n');
    if (insertLines.length === 0) {
      return finalize(endLines, { blockStartLine: startLine, charOffset: 0 });
    }
    const repLines = [...insertLines, '', ...endLines];
    return finalize(repLines, {
      blockStartLine: startLine + insertLines.length - 1,
      charOffset: insertLines[insertLines.length - 1]?.length ?? 0,
    });
  }

  // Case 4: Both start and end blocks have surviving content
  const canMerge =
    isMergeableType(startBlock, s) &&
    isMergeableType(endBlock, e) &&
    !splitAtInsert &&
    !insertAsBlocks &&
    !normalizedInsert.includes('\n');

  if (canMerge) {
    let tailInline = e.survivingInline ?? e.survivingMarkdown;
    if (startBlock.type === 'heading') {
      tailInline = tailInline.replace(/\r?\n/g, ' ');
    }
    const basePrefix = `${s.survivingMarkdown}${normalizedInsert}`;
    const mergedMain =
      normalizedInsert === '' && basePrefix === '' && tailInline === ''
        ? ''
        : `${basePrefix}${tailInline}`;
    const repParts: string[] = mergedMain ? [mergedMain] : [];
    if (e.extraListMarkdown) {
      if (startBlock.type === 'list') {
        repParts.push(e.extraListMarkdown);
      } else {
        if (repParts.length > 0) repParts.push('');
        repParts.push(e.extraListMarkdown);
      }
    }
    const repLines = repParts.join('\n').split('\n');
    const baseOffset =
      s.survivingPrefixTextLen ?? countVisibleCharsBeforeCut(s.survivingMarkdown, startBlock.type);
    return finalize(repLines, {
      blockStartLine: startLine,
      charOffset: baseOffset + normalizedInsert.length,
    });
  }

  // Non-mergeable case: keep start block and end block separated cleanly
  const startPart =
    normalizedInsert && startBlock.type === 'code'
      ? appendInsideCodeFence(s.survivingMarkdown, normalizedInsert)
      : s.survivingMarkdown.trimEnd();
  const startPartLines = startPart.split('\n');

  if (splitAtInsert) {
    const endLines = e.survivingMarkdown.split('\n');
    const repLines = [...startPartLines, '', ...endLines];
    return finalize(repLines, {
      blockStartLine: startLine + startPartLines.length + 1,
      charOffset: 0,
    });
  }

  if (normalizedInsert && startBlock.type !== 'code') {
    const endLines = e.survivingMarkdown.split('\n');
    if (insertAsBlocks || startBlock.type === 'table') {
      const insertLines = normalizedInsert.trim().split('\n');
      const repLines = [...startPartLines, '', ...insertLines, '', ...endLines];
      return finalize(repLines, {
        blockStartLine: startLine + startPartLines.length + insertLines.length,
        charOffset: insertLines[insertLines.length - 1]?.length ?? 0,
      });
    }
    const insertLines = normalizedInsert.split('\n');
    const firstCombined = `${startPart}${insertLines[0]}`;
    const middleLines = [firstCombined, ...insertLines.slice(1)];
    const repLines = [...middleLines, '', ...endLines];
    return finalize(repLines, {
      blockStartLine: startLine + middleLines.length - 1,
      charOffset:
        insertLines.length === 1
          ? (s.survivingPrefixTextLen ?? 0) + normalizedInsert.length
          : insertLines[insertLines.length - 1]?.length ?? 0,
    });
  }

  const endLines = e.survivingMarkdown.split('\n');
  const repLines = [...startPartLines, '', ...endLines];
  return finalize(repLines, null);
}

/**
 * Applies multiple non-overlapping block line replacements atomically from bottom to top.
 */
export function spliceMultipleBlocks(
  originalText: string,
  edits: Array<{ startLine: number; endLine: number; replacement: string }>
): string {
  const sorted = [...edits].sort((a, b) => b.startLine - a.startLine);
  let next = originalText;
  for (const edit of sorted) {
    next = spliceBlockLines(next, edit.startLine, edit.endLine, edit.replacement);
  }
  return next;
}
