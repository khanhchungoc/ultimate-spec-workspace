/**
 * Guards for anything the host writes, moves or records (no `vscode` import so unit tests run
 * directly in Node).
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const PROTECTED_CONFIG_DIRS = new Set(['.git', '.vscode']);

export function isProtectedConfigPath(targetPath: string, rootDir: string): boolean {
  const rel = path.relative(path.resolve(rootDir), path.resolve(targetPath)).replace(/\\/g, '/');
  return rel.split('/').some((seg) => PROTECTED_CONFIG_DIRS.has(seg.toLowerCase()));
}

/** Real location of a path, following links (dangling ones too) even when the file does not exist yet. */
function realTarget(p: string, depth = 0): string {
  try {
    return fs.realpathSync(p);
  } catch {
    // Missing, or a link to something missing.
  }
  if (depth < 40) {
    try {
      return realTarget(path.resolve(path.dirname(p), fs.readlinkSync(p)), depth + 1);
    } catch {
      // Not a link.
    }
  }
  const parent = path.dirname(p);
  return parent === p ? p : path.join(realTarget(parent, depth), path.basename(p));
}

/** `isReallyInside` for many files at once: the root folders are looked up only once. */
export function createInsideCheck(roots: readonly string[]): (target: string) => boolean {
  const realKey = (p: string) => {
    const real = realTarget(path.resolve(p));
    return process.platform === 'win32' ? real.toLowerCase() : real;
  };
  const realRoots = roots.map(realKey);
  return (target) => {
    const real = realKey(target);
    return realRoots.some((root) => {
      const rel = path.relative(root, real);
      return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
    });
  };
}

export function isReallyInside(target: string, roots: readonly string[]): boolean {
  return createInsideCheck(roots)(target);
}

/** Where a write would really land when a symbolic link leads out of the workspace, else null. */
export function outsideLinkTarget(target: string, roots: readonly string[]): string | null {
  const abs = path.resolve(target);
  const real = realTarget(abs);
  return real === abs || isReallyInside(abs, roots) ? null : real;
}

/** Asks once per file per session; a refusal is asked again next time. */
export function createWriteApprovals() {
  const asked = new Map<string, Promise<boolean>>();
  return (key: string, ask: () => PromiseLike<boolean>): Promise<boolean> => {
    let answer = asked.get(key);
    if (!answer) {
      answer = Promise.resolve(ask()).then((ok) => {
        if (!ok) asked.delete(key);
        return ok;
      });
      asked.set(key, answer);
    }
    return answer;
  };
}

const TEMP_PREFIX = '.~sb-';

/** A file `safeWriteFile` is in the middle of writing: the file lists and watcher leave it out. */
export function isTempWriteName(relPath: string): boolean {
  const name = relPath.slice(relPath.replace(/\\/g, '/').lastIndexOf('/') + 1);
  return name.startsWith(TEMP_PREFIX) && name.endsWith('.tmp');
}

/**
 * Writes through a temp file in the same folder, so a failed write never leaves a half-written
 * file. A symbolic link stays a link (its real file is written) and the file mode is kept.
 */
export async function safeWriteFile(target: string, data: string | Uint8Array): Promise<void> {
  const dest = realTarget(path.resolve(target));
  let mode: number | undefined;
  try {
    mode = (await fs.promises.stat(dest)).mode & 0o7777;
    // A rename would replace a read-only file; let the direct write below report it instead.
    await fs.promises.access(dest, fs.constants.W_OK);
  } catch {
    if (mode !== undefined) return fs.promises.writeFile(dest, data);
  }
  const tmp = path.join(path.dirname(dest), `${TEMP_PREFIX}${process.pid}-${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    try {
      await fs.promises.writeFile(tmp, data, { flag: 'wx' });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      // The folder does not take new files, but the file itself may still be writable.
      if (code !== 'EACCES' && code !== 'EPERM') throw err;
      await fs.promises.writeFile(dest, data);
      return;
    }
    if (mode !== undefined) await fs.promises.chmod(tmp, mode).catch(() => undefined);
    try {
      await fs.promises.rename(tmp, dest);
    } catch {
      await fs.promises.writeFile(dest, data);
    }
  } finally {
    await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
  }
}

const MAX_NAME_TRIES = 1000;

/**
 * Saves a new file in `dir`, as "name-2.png" and so on when the name is taken, and returns its
 * path. Never writes to something that is already there. `allowFolder` is asked before anything
 * is created; null when it refuses.
 */
export async function writeNewFile(
  dir: string,
  name: string,
  data: Uint8Array,
  opts: { allowFolder: () => PromiseLike<boolean>; beforeWrite?: (target: string) => void }
): Promise<string | null> {
  if (!(await opts.allowFolder())) return null;
  await fs.promises.mkdir(dir, { recursive: true });
  const { name: stem, ext } = path.parse(name);
  for (let i = 1; i <= MAX_NAME_TRIES; i++) {
    const target = path.join(dir, i === 1 ? name : `${stem}-${i}${ext}`);
    // A link to a missing file is taken too: on Windows even an exclusive create follows it.
    const taken = await fs.promises.lstat(target).then(() => true, () => false);
    if (taken) continue;
    opts.beforeWrite?.(target);
    try {
      await fs.promises.writeFile(target, data, { flag: 'wx' });
      return target;
    } catch (err) {
      // The name was taken after the check above.
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error(`Too many files are named like "${name}"`);
}

/** Why a diagram file must not be overwritten, or null. */
export function diagramSaveProblem(
  filePath: string,
  lastSent: string | undefined,
  onDisk: string | null,
  next: string
): string | null {
  const name = path.basename(filePath);
  // Mermaid files embedded in a spec are saved through the same message as HTML diagrams.
  if (!/\.(html?|mmd|mermaid)$/i.test(name)) return `"${name}" is not a diagram file, so it was not saved.`;
  if (lastSent !== undefined && onDisk !== null && onDisk !== lastSent && onDisk !== next) {
    return `"${name}" changed on disk since it was opened, so it was not overwritten. Reload it, then make your change again.`;
  }
  return null;
}

export interface MoveResult<M> {
  /** Moves still in effect afterwards. */
  moved: M[];
  error?: unknown;
}

/** Renames all, or none: after a failure the finished renames are undone in reverse order. */
export async function moveWithRollback<M extends { from: string; to: string }>(
  moves: readonly M[],
  rename: (from: string, to: string) => PromiseLike<void>
): Promise<MoveResult<M>> {
  const done: M[] = [];
  try {
    for (const m of moves) {
      await rename(m.from, m.to);
      done.push(m);
    }
    return { moved: done };
  } catch (error) {
    const stuck: M[] = [];
    for (const m of done.reverse()) {
      try {
        await rename(m.to, m.from);
      } catch {
        stuck.unshift(m);
      }
    }
    return { moved: stuck, error };
  }
}

/** Runs at most `max` tasks at a time; the rest wait their turn. */
export function createLimiter(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/** A file itself, or every file below a folder. */
export function listFilesSync(abs: string): string[] {
  try {
    if (!fs.lstatSync(abs).isDirectory()) return [abs];
    return fs.readdirSync(abs).flatMap((name) => listFilesSync(path.join(abs, name)));
  } catch {
    return [];
  }
}
