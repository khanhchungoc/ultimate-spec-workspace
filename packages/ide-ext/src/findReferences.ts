/**
 * Node host helper for finding incoming workspace references to a file.
 * No `vscode` import so unit tests run directly in Node.
 */
import type { FindReferencesResult } from '../../shared/src/adapterTypes.ts';
import {
  isBinaryExtension,
  isLinkingExtension,
  looksBinary,
  MAX_SCAN_BYTES,
} from '../../shared/src/linkScan.ts';
import { createReferenceScanner } from '../../shared/src/references.ts';
import { readTextIfSmall, streamLinkingFiles } from './linkScanIO';

export interface ReferenceCandidate {
  absPath: string;
  relPath: string;
  rootPrefix?: string;
}

export interface FindWorkspaceReferencesOptions {
  signal?: AbortSignal;
  caseInsensitive?: boolean;
  maxMatches?: number;
}

export function collectReferenceCandidates(
  relPaths: Iterable<string>,
  resolveAbs: (relPath: string) => string | null,
  multiRoot: boolean
): ReferenceCandidate[] {
  const candidates: ReferenceCandidate[] = [];
  for (const rel of relPaths) {
    if (!isLinkingExtension(rel)) continue;
    const absPath = resolveAbs(rel);
    if (!absPath) continue;
    const normRel = rel.replace(/\\/g, '/');
    const slashIdx = normRel.indexOf('/');
    const rootPrefix = multiRoot && slashIdx > 0 ? normRel.slice(0, slashIdx) : '';
    candidates.push({ absPath, relPath: normRel, rootPrefix });
  }
  return candidates;
}

export async function findWorkspaceReferences(
  targetRelPath: string,
  candidates: readonly ReferenceCandidate[],
  opts: FindWorkspaceReferencesOptions = {}
): Promise<FindReferencesResult> {
  const signal = opts.signal;
  if (signal?.aborted) {
    return { groups: [], totalMatches: 0 };
  }

  const byAbs = new Map<string, ReferenceCandidate>();
  const linkingAbsPaths: string[] = [];
  for (const c of candidates) {
    if (!isLinkingExtension(c.relPath)) continue;
    if (!byAbs.has(c.absPath)) {
      byAbs.set(c.absPath, c);
      linkingAbsPaths.push(c.absPath);
    }
  }

  const scanner = createReferenceScanner({
    targetPath: targetRelPath,
    caseInsensitive: opts.caseInsensitive ?? process.platform === 'win32',
    maxMatches: opts.maxMatches,
  });

  let hitCap = false;
  await streamLinkingFiles(linkingAbsPaths, {
    readFile: (absPath) => readTextIfSmall(absPath, MAX_SCAN_BYTES, isBinaryExtension, looksBinary),
    onFile: (absPath, text) => {
      const meta = byAbs.get(absPath);
      if (!meta) return;
      if (!scanner.scanFile({ path: meta.relPath, text, rootPrefix: meta.rootPrefix })) {
        hitCap = true;
      }
    },
    isCancelled: () => Boolean(signal?.aborted) || hitCap,
  });

  return scanner.finish();
}
