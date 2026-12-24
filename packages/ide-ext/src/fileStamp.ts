/** Tells whether a file is still the one that was read (plain Node, no `vscode` import). */
import * as crypto from 'crypto';
import { promises as fsp, type Stats } from 'fs';

/** After this time, a new change cannot get the same time stamp as the last one. */
export const SETTLED_MS = 2000;

/** Some drives keep no modified or change time. Without both, a stamp proves nothing. */
const hasTimes = (stat: Stats): boolean => stat.mtimeMs > 0 && stat.ctimeMs > 0;

const statStamp = (stat: Stats): string => [stat.mtimeMs, stat.ctimeMs, stat.size, stat.ino].join(':');
const hashOf = (text: string): string => crypto.createHash('sha1').update(text).digest('base64url');

/** The stamp for a text whose file has no times or changed a moment ago: it names the text, not the file. */
const textStamp = (text: string): string => `~${hashOf(text)}`;
export const isTextStamp = (stamp: string): boolean => stamp.startsWith('~');

/** Quick check without a read. False if the file changed or if its drive keeps no times. */
export function matchesStat(stat: Stats, stamp: string): boolean {
  return stat.isFile() && hasTimes(stat) && stamp.startsWith(`${statStamp(stat)}|`);
}

/** Sure check: it compares the text and ignores the times. A file that was too large to read counts as the same. */
export async function hasSameText(file: string, stamp: string): Promise<boolean> {
  const hash = stamp.slice(stamp.indexOf('|') + 1);
  if (!hash) return true;
  const text = await fsp.readFile(file, 'utf8').catch(() => null);
  return text !== null && hashOf(text) === hash;
}

/** The text and its stamp. The text is null when the file is larger than `maxBytes`. */
export async function readStamped(file: string, maxBytes: number): Promise<{ text: string | null; stamp: string } | null> {
  const before = await fsp.stat(file);
  if (!before.isFile()) return null;
  if (before.size > maxBytes) return { text: null, stamp: `${statStamp(before)}|` };
  const settled = hasTimes(before) && Date.now() - Math.max(before.mtimeMs, before.ctimeMs) > SETTLED_MS;
  const text = await fsp.readFile(file, 'utf8');
  // On Windows the read itself can move the change time (ctime), so the stamp is from after the read.
  const after = await fsp.stat(file);
  const same = after.mtimeMs === before.mtimeMs && after.size === before.size && after.ino === before.ino;
  return { text, stamp: settled && same ? `${statStamp(after)}|${hashOf(text)}` : textStamp(text) };
}

/** The stamp of the file, if it still holds the text of this text stamp and did not change a moment ago. */
export async function settleStamp(file: string, stamp: string, maxBytes: number): Promise<string | null> {
  const now = await readStamped(file, maxBytes).catch(() => null);
  return now && now.text !== null && !isTextStamp(now.stamp) && textStamp(now.text) === stamp ? now.stamp : null;
}
