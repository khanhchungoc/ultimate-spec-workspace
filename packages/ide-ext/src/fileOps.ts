import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { makeMover, rewriteLinks, type Move } from './linkRewrite';
import { createLinkScanner, isBinaryExtension, looksBinary, MAX_SCAN_BYTES } from './linkScan';
import {
  collectLinkingFiles,
  decodeUtf8Exact,
  listLinkingFilesUnder,
  readTextIfSmall,
  refreshLinkRewrites,
  streamLinkingFiles,
  writeFilesAsync,
  type LinkRewrite,
} from './linkScanIO';
import { moveWithRollback, safeWriteFile } from './safeFiles';

/**
 * File management for both file lists (the spec browser's Files drawer and
 * the VS Code sidebar): rename, move, copy, paste, duplicate, delete, new
 * file / folder, add files from the computer, copy path, reveal.
 * Moves and renames offer to fix links in other specs (plain text rewrite).
 *
 * Paths from the webview are workspace-relative ('' = the workspace root).
 */
export type FileOp =
  | { op: 'rename'; path: string; newName: string }
  | { op: 'move'; paths: string[]; targetDir: string }
  | { op: 'copy'; paths: string[]; targetDir: string }
  | { op: 'duplicate'; paths: string[] }
  | { op: 'clipboard'; paths: string[]; cut: boolean }
  | { op: 'paste'; targetDir: string }
  | { op: 'delete'; paths: string[] }
  | { op: 'newFile'; dir: string; name: string }
  | { op: 'newFolder'; dir: string; name: string }
  | { op: 'import'; targetDir: string; files: { name: string; base64: string }[]; dirs?: string[] }
  | { op: 'importUris'; targetDir: string; uris: string[] }
  | { op: 'pickImport'; targetDir: string }
  | { op: 'copyPath'; paths: string[] }
  | { op: 'copyText'; text: string }
  | { op: 'reveal'; path: string }
  | { op: 'openWith'; path: string };

/** Paths (workspace-relative) of what the operation created or moved to. */
export interface FileOpResult {
  paths: string[];
}

export interface ConfirmDialogRequest {
  title: string;
  message: string;
  sections?: { heading: string; items: string[] }[];
  buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[];
}
/** Resolves to the chosen button id, or null when cancelled (Esc / Cancel / closed). The UI always adds its own Cancel button. */
export type ConfirmFn = (req: ConfirmDialogRequest) => Promise<string | null>;

export interface FileOpsDeps {
  /** Absolute path for a workspace-relative path ('' = the root), or null when outside. */
  resolve(relPath: string): string | null;
  toRel(absPath: string): string;
  /** Root folder that holds an absolute path. */
  rootOf(absPath: string): string;
  /** Inside .git or .vscode: nothing there is changed, copied or created. */
  isProtected(absPath: string): boolean;
  /** Every file in the workspace (absolute paths), skipping node_modules, .git and dot folders. */
  listWorkspaceFiles(): string[] | Promise<string[]>;
  /** Files and folders the browser changes itself: no "changed outside" markers. */
  markOwnChange(absPath: string): void;
  /**
   * Tell every file list to reload, and open tabs to follow moved files. `linksUpdated`: files
   * (absolute, at their new place) whose links were just updated for a move.
   */
  afterChange(moves: { from: string; to: string }[], linksUpdated?: string[]): void;
  /**
   * Before a move: give the "last reviewed" copies of the files whose links are about to be
   * updated the same fixes, so the update is not shown as a change. `fix` returns the fixed text,
   * or null when the copy needs none. Returns the write, run once the files have moved.
   */
  updateReviewedCopies?(
    files: { oldAbs: string; fix(text: string): string | null }[]
  ): Promise<(() => Promise<void>) | void>;
  /** Called after files or folders are deleted so host stores (e.g. undo history) can clean up. */
  onDelete?(absPaths: string[]): void;
}

const isWin = process.platform === 'win32';
const slash = (p: string) => p.replace(/\\/g, '/');
/** Files whose links are kept up to date on moves. */
export const LINKING_EXTENSIONS = new Set(['.md', '.html']);
/** Maximum decoded size allowed for webview fileOp import payloads (50 MB). */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

let clipboard: { abs: string[]; cut: boolean } = { abs: [], cut: false };

export function createFileOps(deps: FileOpsDeps) {
  const mustResolve = (rel: string): string => {
    const abs = deps.resolve(rel);
    if (!abs) throw new Error(rel ? `Outside the workspace: ${rel}` : 'Choose a folder first');
    return abs;
  };
  const samePath = (a: string, b: string) => (isWin ? a.toLowerCase() === b.toLowerCase() : a === b);
  const assertNotWorkspaceRoot = (abs: string): string => {
    const root = deps.rootOf(abs);
    if (root && samePath(path.resolve(abs), path.resolve(root))) {
      throw new Error('Cannot perform this operation on the workspace root');
    }
    return abs;
  };
  const assertAllowed = (abs: string): string => {
    if (deps.isProtected(abs)) {
      throw new Error(`Protected folder (.git or .vscode): ${deps.toRel(abs) || abs}`);
    }
    return abs;
  };
  const mustResolveEditable = (rel: string): string => assertAllowed(mustResolve(rel));
  const mustResolveNonRoot = (rel: string): string => {
    if (!rel || !rel.trim()) throw new Error('Cannot perform this operation on the workspace root');
    return assertNotWorkspaceRoot(mustResolveEditable(rel));
  };
  const warnNotUtf8 = (count: number) => {
    if (!count) return;
    void vscode.window.showWarningMessage(
      `Links were not updated in ${count} ${count === 1 ? 'file' : 'files'} not saved as UTF-8.`
    );
  };
  const exists = (abs: string) => fs.existsSync(abs);
  const isDir = (abs: string) => {
    try {
      return fs.statSync(abs).isDirectory();
    } catch {
      return false;
    }
  };
  const isInside = (child: string, parent: string) => {
    const rel = path.relative(parent, child);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };

  /** "name copy.md", "name copy 2.md", ... when the name is taken. */
  function freeName(dir: string, name: string, suffix = ' copy'): string {
    if (!exists(path.join(dir, name))) return path.join(dir, name);
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 1; ; i++) {
      const candidate = path.join(dir, `${stem}${suffix}${i > 1 ? ` ${i}` : ''}${ext}`);
      if (!exists(candidate)) return candidate;
    }
  }

  function checkName(name: string) {
    const n = name.trim();
    if (!n || n === '.' || n === '..' || /[\\/:*?"<>|]/.test(n)) {
      throw new Error(`"${name}" is not a valid file name`);
    }
    return n;
  }

  // ---- link updates -----------------------------------------------------------

  /** `fix`: the same link updates for another version of the file (its reviewed copy). */
  type LinkPlan = (LinkRewrite & { oldAbs: string; newAbs: string })[];
  interface LinkCheck {
    plan: LinkPlan;
    /** The same updates when only some of the moves happened. */
    replan(moved: Move[]): LinkPlan;
    /** Files left out because rewriting them would corrupt their encoding. */
    notUtf8: number;
    /** Workspace-relative paths of other files that name a moved item. */
    mentioned: string[];
  }

  const readLinkingText = (file: string, onNotUtf8?: (file: string) => void) =>
    readTextIfSmall(file, MAX_SCAN_BYTES, isBinaryExtension, looksBinary, onNotUtf8);
  const isLinkingFile = (file: string) => LINKING_EXTENSIONS.has(path.extname(file).toLowerCase());

  interface LinkScanProgress {
    isCancelled?: () => boolean;
    onProgress?: (done: number, total: number) => void;
  }

  /**
   * Filters to linking files (.md / .html), searches for references to moved items
   * (or files inside moved folders), and rewrites links only in those.
   * Returns null if cancelled.
   */
  async function planLinkUpdates(moves: Move[], opts?: LinkScanProgress): Promise<LinkCheck | null> {
    if (opts?.isCancelled?.()) return null;
    const slashed = moves.map((m) => ({ from: slash(m.from), to: slash(m.to), isDir: isDir(m.from) }));
    const mover = makeMover(slashed, isWin);
    const seen = new Map<string, boolean>();
    const cachedExists = (p: string) => {
      let v = seen.get(p);
      if (v === undefined) seen.set(p, (v = fs.existsSync(p)));
      return v;
    };
    const notUtf8 = new Set<string>();
    const scanner = createLinkScanner(slashed, {
      caseInsensitive: isWin,
      mover,
      isLinking: isLinkingFile,
      rewrite: (f) => {
        const newS = mover(f.file) ?? f.file;
        return rewriteLinks(f.text, f.file, newS, mover, { root: slash(deps.rootOf(f.file)), exists: cachedExists });
      },
    });
    const [workspaceFiles, movedFiles] = await Promise.all([
      deps.listWorkspaceFiles(),
      listLinkingFilesUnder(
        moves.map((m) => m.from),
        isLinkingFile,
        opts?.isCancelled
      ),
    ]);
    if (opts?.isCancelled?.()) return null;
    const candidates = collectLinkingFiles(workspaceFiles, movedFiles, isLinkingFile, isWin);
    const streamResult = await streamLinkingFiles(candidates, {
      readFile: (file) => readLinkingText(file, (f) => notUtf8.add(f)),
      onFile: (file, text) => scanner.scanFile({ file: slash(file), text }),
      onProgress: opts?.onProgress,
      isCancelled: opts?.isCancelled,
    });
    if (streamResult.cancelled) return null;
    const found = scanner.finish();
    const rel = (abs: string) => deps.toRel(abs) || path.basename(abs);
    const entry = (file: string, follow: typeof mover, exists: (p: string) => boolean) => {
      const newS = follow(file) ?? file;
      return {
        oldAbs: path.normalize(file),
        newAbs: path.normalize(newS),
        fix: (text: string) =>
          rewriteLinks(text, file, newS, follow, { root: slash(deps.rootOf(file)), exists }),
      };
    };
    return {
      plan: found.affected.map((a) => ({ ...entry(a.file, mover, cachedExists), text: a.text })),
      replan: (moved) => {
        const sub = makeMover(
          slashed.filter((s) => moved.some((m) => slash(m.from) === s.from)),
          isWin
        );
        // Some files have moved by now: look for them where they are.
        const exists = (p: string) => fs.existsSync(sub(p) ?? p);
        return found.affected.map((a) => ({ ...entry(a.file, sub, exists), text: null }));
      },
      notUtf8: notUtf8.size,
      mentioned: found.mentioned.map((f) => rel(path.normalize(f))),
    };
  }

  /** Asks before moving when links would break. Returns null when cancelled. */
  async function confirmLinkUpdates(
    moves: Move[],
    verb: 'Moving' | 'Renaming',
    confirm: ConfirmFn
  ): Promise<Pick<LinkCheck, 'plan' | 'replan' | 'notUtf8'> | null> {
    const what = moves.length === 1 ? `"${path.basename(moves[0].from)}"` : `${moves.length} items`;
    const linkCheck = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Checking links for ${what}…`,
        cancellable: true,
      },
      async (progress, token) => {
        let lastPct = 0;
        let lastReportAt = 0;
        return planLinkUpdates(moves, {
          isCancelled: () => token.isCancellationRequested,
          onProgress: (done, total) => {
            const now = Date.now();
            if (done !== 1 && done !== total && now - lastReportAt < 60) return;
            lastReportAt = now;
            const pct = total > 0 ? Math.round((done / total) * 100) : 100;
            const delta = Math.max(0, pct - lastPct);
            lastPct = Math.max(lastPct, pct);
            progress.report({ message: `${done} / ${total} files`, increment: delta });
          },
        });
      }
    );
    if (!linkCheck) return null;
    const { plan, mentioned } = linkCheck;
    if (plan.length === 0 && mentioned.length === 0) return linkCheck;
    const names = plan.map((p) => deps.toRel(p.newAbs) || path.basename(p.newAbs));
    const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
    const also = mentioned.length ? [{ heading: 'Also mentioned in (not changed)', items: mentioned }] : [];
    if (plan.length === 0) {
      const pick = await confirm({
        title: 'Update links?',
        message: `${verb} ${what}: no links need updating, but ${count(mentioned.length)} mention it.`,
        sections: also,
        buttons: [{ id: 'ok', label: verb === 'Renaming' ? 'Rename' : 'Move', primary: true }],
      });
      return pick === 'ok' ? linkCheck : null;
    }
    const pick = await confirm({
      title: 'Update links?',
      message: `${verb} ${what} affects links in ${count(names.length)}.`,
      sections: [{ heading: 'Files with affected links', items: names }, ...also],
      buttons: [
        { id: 'update', label: 'Update links', primary: true },
        { id: 'skip', label: verb === 'Renaming' ? 'Rename without updating' : 'Move without updating' },
      ],
    });
    if (pick === 'update') return linkCheck;
    if (pick === 'skip') return { plan: [], replan: () => [], notUtf8: 0 };
    return null;
  }

  async function writeLinkPlan(plan: LinkPlan, onProgress?: (done: number, total: number) => void) {
    await refreshLinkRewrites(plan, (p) => readLinkingText(p.newAbs));
    await writeFilesAsync(
      plan.flatMap((p) => (p.text === null ? [] : [{ path: p.newAbs, text: p.text }])),
      { onProgress, write: safeWriteFile }
    );
  }

  // ---- operations -------------------------------------------------------------

  async function moveAll(sources: string[], targetDirAbs: string, confirm: ConfirmFn): Promise<string[]> {
    const moves: Move[] = [];
    for (const src of sources) {
      const dest = path.join(targetDirAbs, path.basename(src));
      if (samePath(src, dest)) continue;
      assertAllowed(dest);
      if (isInside(targetDirAbs, src)) throw new Error(`Cannot move "${path.basename(src)}" into itself`);
      if (exists(dest)) throw new Error(`"${path.basename(src)}" already exists in that folder`);
      if (moves.some((m) => samePath(m.to, dest))) {
        throw new Error(`Two of the selected items are named "${path.basename(src)}". Nothing was moved.`);
      }
      moves.push({ from: src, to: dest });
    }
    return applyMoves(moves, confirm);
  }

  async function applyMoves(moves: Move[], confirm: ConfirmFn, verb: 'Moving' | 'Renaming' = 'Moving'): Promise<string[]> {
    if (moves.length === 0) return [];
    const check = await confirmLinkUpdates(moves, verb, confirm);
    if (!check) return [];
    const { plan } = check;
    let moved = moves;
    const runMoveAndWrite = async (report?: (done: number, total: number) => void) => {
      // Before anything moves: link checks look at the files where they are now.
      await refreshLinkRewrites(plan, (p) => readLinkingText(p.oldAbs));
      const prepareReviewed = async (files: LinkPlan) =>
        files.length ? await deps.updateReviewedCopies?.(files).catch(() => undefined) : undefined;
      let saveReviewed = await prepareReviewed(plan);
      const result = await moveWithRollback(moves, (from, to) => {
        deps.markOwnChange(from);
        deps.markOwnChange(to);
        return vscode.workspace.fs.rename(vscode.Uri.file(from), vscode.Uri.file(to), { overwrite: false });
      });
      let written = plan;
      if (result.error) {
        if (!result.moved.length) throw result.error;
        // Some files could not be moved back: finish the job for those.
        moved = result.moved;
        written = check.replan(moved);
        saveReviewed = await prepareReviewed(written);
      }
      try {
        await saveReviewed?.().catch(() => undefined);
        if (written.length) await writeLinkPlan(written, report);
      } finally {
        deps.afterChange(moved, written.map((p) => p.newAbs));
      }
      if (result.error) {
        const reason = result.error instanceof Error ? result.error.message : String(result.error);
        throw new Error(
          `Only ${moved.length} of ${moves.length} items were moved, and they could not be moved back: ${reason}`
        );
      }
    };
    if (plan.length > 0) {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Updating links in ${plan.length} ${plan.length === 1 ? 'file' : 'files'}…`,
          cancellable: false,
        },
        async (progress) => {
          let lastPct = 0;
          let lastReportAt = 0;
          await runMoveAndWrite((done, total) => {
            const now = Date.now();
            if (done !== 1 && done !== total && now - lastReportAt < 60) return;
            lastReportAt = now;
            const pct = total > 0 ? Math.round((done / total) * 100) : 100;
            const delta = Math.max(0, pct - lastPct);
            lastPct = Math.max(lastPct, pct);
            progress.report({ message: `${done} / ${total} files`, increment: delta });
          });
        }
      );
    } else {
      await runMoveAndWrite();
    }
    warnNotUtf8(check.notUtf8);
    return moves.map((m) => deps.toRel(m.to));
  }

  /**
   * Copies. A copy's own relative links are fixed so they still point at the
   * same files (not for files added from outside the workspace).
   */
  async function copyAll(sources: string[], targetDirAbs: string, fixLinks = true): Promise<string[]> {
    const copies: Move[] = [];
    for (const src of sources) {
      if (isInside(targetDirAbs, src) && isDir(src) && !samePath(targetDirAbs, path.dirname(src))) {
        throw new Error(`Cannot copy "${path.basename(src)}" into itself`);
      }
      assertAllowed(src);
      const dest = assertAllowed(freeName(targetDirAbs, path.basename(src)));
      deps.markOwnChange(dest);
      await vscode.workspace.fs.copy(vscode.Uri.file(src), vscode.Uri.file(dest), { overwrite: false });
      copies.push({ from: src, to: dest });
    }
    if (fixLinks) await fixCopiedLinks(copies);
    deps.afterChange([]);
    return copies.map((c) => deps.toRel(c.to));
  }

  async function fixCopiedLinks(copies: Move[]) {
    let notUtf8 = 0;
    const mover = makeMover(
      copies.map((c) => ({ from: slash(c.from), to: slash(c.to) })),
      isWin
    );
    for (const c of copies) {
      for (const dest of listFilesUnder(c.to)) {
        const src = path.join(c.from, path.relative(c.to, dest));
        const text = decodeUtf8Exact(fs.readFileSync(dest));
        if (text === null) {
          notUtf8++;
          continue;
        }
        const next = rewriteLinks(text, slash(src), slash(dest), mover, {
          root: slash(deps.rootOf(src)),
          exists: (p) => fs.existsSync(p),
        });
        if (next !== null) await safeWriteFile(dest, next);
      }
    }
    warnNotUtf8(notUtf8);
  }

  function listFilesUnder(abs: string): string[] {
    if (!isDir(abs)) return LINKING_EXTENSIONS.has(path.extname(abs).toLowerCase()) ? [abs] : [];
    return fs.readdirSync(abs).flatMap((name) => listFilesUnder(path.join(abs, name)));
  }

  async function remove(sources: string[], confirm: ConfirmFn) {
    for (const src of sources) assertNotWorkspaceRoot(src);
    const where = isWin ? 'Recycle Bin' : 'Trash';
    const what = sources.length === 1 ? `"${path.basename(sources[0])}"` : `${sources.length} items`;
    const pick = await confirm({
      title: `Delete ${what}?`,
      message: `You can restore it from the ${where}.`,
      buttons: [{ id: 'delete', label: `Move to ${where}`, primary: true, danger: true }],
    });
    if (pick !== 'delete') return;
    for (const src of sources) {
      deps.markOwnChange(src);
      await vscode.workspace.fs.delete(vscode.Uri.file(src), { recursive: true, useTrash: true });
    }
    deps.onDelete?.(sources);
    deps.afterChange([]);
  }

  function checkRelSegments(relPath: string): string[] {
    if (!relPath || relPath.startsWith('/') || relPath.includes('\\')) {
      throw new Error(`"${relPath}" is not a valid relative path`);
    }
    const parts = relPath.split('/');
    if (!parts.length || parts.some((p) => !p)) {
      throw new Error(`"${relPath}" is not a valid relative path`);
    }
    return parts.map((p) => checkName(p));
  }

  async function writeNew(
    dirAbs: string,
    files: { name: string; data: Uint8Array }[],
    dirs: string[] = []
  ): Promise<string[]> {
    // Checked before anything is written, so a blocked name does not leave half an import behind.
    for (const name of [...dirs, ...files.map((f) => f.name)]) assertAllowed(path.join(dirAbs, name));
    const out: string[] = [];
    const rootDirMap = new Map<string, string>();
    const resolveTopDir = (top: string): string => {
      const existing = rootDirMap.get(top);
      if (existing) return existing;
      const mapped = freeName(dirAbs, top, '');
      if (!isInside(mapped, dirAbs)) throw new Error(`Outside the target folder: ${top}`);
      rootDirMap.set(top, mapped);
      out.push(deps.toRel(mapped));
      return mapped;
    };

    for (const dirRel of dirs) {
      const segs = checkRelSegments(dirRel);
      const mappedTop = resolveTopDir(segs[0]);
      const destDir = segs.length === 1 ? mappedTop : path.join(mappedTop, ...segs.slice(1));
      if (!isInside(destDir, dirAbs)) throw new Error(`Outside the target folder: ${dirRel}`);
      deps.markOwnChange(destDir);
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(destDir));
    }

    for (const f of files) {
      const segs = checkRelSegments(f.name);
      let dest: string;
      if (segs.length === 1) {
        dest = freeName(dirAbs, segs[0], '');
        out.push(deps.toRel(dest));
      } else {
        const mappedTop = resolveTopDir(segs[0]);
        dest = path.join(mappedTop, ...segs.slice(1));
        const parentAbs = path.dirname(dest);
        if (!isInside(parentAbs, dirAbs)) throw new Error(`Outside the target folder: ${f.name}`);
        deps.markOwnChange(parentAbs);
        await vscode.workspace.fs.createDirectory(vscode.Uri.file(parentAbs));
      }
      if (!isInside(dest, dirAbs)) throw new Error(`Outside the target folder: ${f.name}`);
      deps.markOwnChange(dest);
      await vscode.workspace.fs.writeFile(vscode.Uri.file(dest), f.data);
    }
    deps.afterChange([]);
    return out;
  }

  async function run(op: FileOp, confirm: ConfirmFn): Promise<FileOpResult> {
    switch (op.op) {
      case 'rename': {
        const src = mustResolveNonRoot(op.path);
        const dest = assertAllowed(path.join(path.dirname(src), checkName(op.newName)));
        if (samePath(src, dest) && path.basename(src) === path.basename(dest)) return { paths: [op.path] };
        if (exists(dest) && !samePath(src, dest)) throw new Error(`"${op.newName}" already exists`);
        return { paths: await applyMoves([{ from: src, to: dest }], confirm, 'Renaming') };
      }
      case 'move':
        return { paths: await moveAll(op.paths.map(mustResolveNonRoot), mustResolveEditable(op.targetDir), confirm) };
      case 'copy':
        return { paths: await copyAll(op.paths.map(mustResolveNonRoot), mustResolveEditable(op.targetDir)) };
      case 'duplicate': {
        const out: string[] = [];
        for (const rel of op.paths) {
          const src = mustResolveNonRoot(rel);
          out.push(...(await copyAll([src], path.dirname(src))));
        }
        return { paths: out };
      }
      case 'clipboard':
        clipboard = { abs: op.paths.map(mustResolveNonRoot), cut: op.cut };
        // Replaces files copied in the OS, so a paste takes whichever copy came last.
        await vscode.env.clipboard.writeText(clipboard.abs.join('\n'));
        return { paths: [] };
      case 'paste': {
        const target = mustResolveEditable(op.targetDir);
        const sources = clipboard.abs.filter(exists);
        if (sources.length === 0) return { paths: [] };
        if (!clipboard.cut) return { paths: await copyAll(sources, target) };
        const moved = await moveAll(sources, target, confirm);
        clipboard = { abs: [], cut: false };
        return { paths: moved };
      }
      case 'delete':
        await remove(op.paths.map(mustResolveNonRoot), confirm);
        return { paths: [] };
      case 'newFile': {
        let name = checkName(op.name);
        if (!path.extname(name)) name += '.md';
        const dir = mustResolveEditable(op.dir);
        const dest = assertAllowed(path.join(dir, name));
        if (exists(dest)) throw new Error(`"${name}" already exists`);
        const title = path.basename(name, path.extname(name));
        const body = path.extname(name).toLowerCase() === '.md' ? `# ${title}\n` : '';
        return { paths: await writeNew(dir, [{ name, data: Buffer.from(body, 'utf8') }]) };
      }
      case 'newFolder': {
        const dest = assertAllowed(path.join(mustResolveEditable(op.dir), checkName(op.name)));
        if (exists(dest)) throw new Error(`"${op.name}" already exists`);
        deps.markOwnChange(dest);
        await vscode.workspace.fs.createDirectory(vscode.Uri.file(dest));
        deps.afterChange([]);
        return { paths: [deps.toRel(dest)] };
      }
      case 'import': {
        let totalBytes = 0;
        const decoded: { name: string; data: Uint8Array }[] = [];
        for (const f of op.files) {
          const b64 = typeof f.base64 === 'string' ? f.base64 : '';
          const estimated = Math.ceil((b64.length * 3) / 4);
          if (estimated > MAX_IMPORT_BYTES) {
            throw new Error(`File "${f.name}" exceeds the 50 MB import size limit`);
          }
          const data = Buffer.from(b64, 'base64');
          if (data.byteLength > MAX_IMPORT_BYTES) {
            throw new Error(`File "${f.name}" exceeds the 50 MB import size limit`);
          }
          totalBytes += data.byteLength;
          if (totalBytes > MAX_IMPORT_BYTES) {
            throw new Error('Total import size exceeds the 50 MB limit');
          }
          decoded.push({ name: f.name, data });
        }
        return {
          paths: await writeNew(mustResolveEditable(op.targetDir), decoded, op.dirs ?? []),
        };
      }
      case 'importUris': {
        const target = mustResolveEditable(op.targetDir);
        const fsPaths: string[] = [];
        for (const raw of op.uris) {
          if (typeof raw !== 'string') continue;
          try {
            const parsed = vscode.Uri.parse(raw.trim());
            if (parsed.scheme === 'file' && parsed.fsPath) fsPaths.push(parsed.fsPath);
          } catch {
            // Skip malformed URIs.
          }
        }
        if (!fsPaths.length) return { paths: [] };
        return { paths: await copyAll(fsPaths, target, false) };
      }
      case 'pickImport': {
        const target = mustResolveEditable(op.targetDir);
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: true,
          canSelectFiles: true,
          canSelectFolders: false,
          openLabel: 'Add to folder',
        });
        if (!picked?.length) return { paths: [] };
        return { paths: await copyAll(picked.map((u) => u.fsPath), target, false) };
      }
      case 'copyPath':
        await vscode.env.clipboard.writeText(op.paths.map(mustResolve).join('\n'));
        return { paths: [] };
      case 'copyText':
        await vscode.env.clipboard.writeText(op.text);
        return { paths: [] };
      case 'reveal':
        await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(mustResolve(op.path)));
        return { paths: [] };
      case 'openWith':
        await vscode.commands.executeCommand('explorer.openWith', vscode.Uri.file(mustResolve(op.path)));
        return { paths: [] };
      default:
        throw new Error('Unknown file operation');
    }
  }

  /** Runs an operation; problems are shown to the user, never thrown at the webview. */
  return async function runFileOp(op: FileOp, confirm: ConfirmFn): Promise<FileOpResult> {
    try {
      return await run(op, confirm);
    } catch (err) {
      void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
      return { paths: [] };
    }
  };
}

