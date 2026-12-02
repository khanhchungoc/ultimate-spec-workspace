/**
 * Personal column widths live in user settings (`tableColWidths`), never in the
 * Markdown file. They are keyed by the table's header row so reordering or
 * inserting tables does not hand one table's widths to another.
 */
import type { SpecBlock } from './parser.ts';
import { tableHeaderSignature } from './outsideChanges.ts';

export interface TableWidthKeys {
  /** `${filePath}::${headerSignature}` (with `#n` appended for repeated headers). */
  key: string;
  /** Old position-based key `${filePath}::${ordinal}`, read once for migration. */
  legacyKey: string;
}

/** Keys for every table block (by block index), in document order. */
export function computeTableWidthKeys(filePath: string, blocks: SpecBlock[]): Map<number, TableWidthKeys> {
  const out = new Map<number, TableWidthKeys>();
  const seen = new Map<string, number>();
  let ordinal = 0;
  blocks.forEach((b, i) => {
    if (b.type !== 'table') return;
    const sig = tableHeaderSignature(b.table?.headers ?? []);
    const n = (seen.get(sig) ?? 0) + 1;
    seen.set(sig, n);
    out.set(i, {
      key: `${filePath}::${n > 1 ? `${sig}#${n}` : sig}`,
      legacyKey: `${filePath}::${ordinal}`,
    });
    ordinal += 1;
  });
  return out;
}

export interface ResolvedTableWidths {
  widths?: number[];
  /** True when the widths came from the legacy key and should be re-saved under `key`. */
  migrate: boolean;
}

/** New-format key wins; otherwise the legacy ordinal key is used once. */
export function resolveSavedTableWidths(
  saved: Record<string, number[]> | undefined,
  keys: TableWidthKeys
): ResolvedTableWidths {
  const current = saved?.[keys.key];
  if (current?.length) return { widths: current, migrate: false };
  const legacy = saved?.[keys.legacyKey];
  if (legacy?.length) return { widths: legacy, migrate: true };
  return { migrate: false };
}

/**
 * Width precedence: personal user widths, then legacy `widths=` from the file,
 * then undefined (renderer defaults).
 */
export function pickTableWidths(
  personal: number[] | undefined,
  legacyFromFile: number[] | undefined
): number[] | undefined {
  return personal?.length ? personal : legacyFromFile?.length ? legacyFromFile : undefined;
}
