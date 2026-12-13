import assert from 'node:assert/strict';

export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  bool(pTrue?: number): boolean;
  pick<T>(items: readonly T[]): T;
  array<T>(minLen: number, maxLen: number, gen: () => T): T[];
  shuffle<T>(items: readonly T[]): T[];
  word(minLen?: number, maxLen?: number): string;
  safeText(minWords?: number, maxWords?: number): string;
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const WORD_BANK = [
  'spec', 'order', 'payment', 'checkout', 'user', 'token', 'retry', 'limit',
  'rule', 'must', 'table', 'header', 'draft', 'review', 'note', 'status',
  'refund', 'valid', 'error', 'guide', 'alpha', 'beta', 'gamma', 'delta',
];

/** Deterministic Mulberry32 PRNG so every property test failure is reproducible. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    return lo + Math.floor(next() * (hi - lo + 1));
  };
  const bool = (pTrue = 0.5): boolean => next() < pTrue;
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new Error('pick() called with empty array');
    return items[Math.floor(next() * items.length)];
  };
  const array = <T>(minLen: number, maxLen: number, gen: () => T): T[] => {
    const len = int(minLen, maxLen);
    const out: T[] = [];
    for (let i = 0; i < len; i++) out.push(gen());
    return out;
  };
  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const word = (minLen = 2, maxLen = 8): string => {
    if (bool(0.6)) return pick(WORD_BANK);
    const len = int(minLen, maxLen);
    let out = '';
    for (let i = 0; i < len; i++) out += ALPHABET[int(0, ALPHABET.length - 1)];
    return out;
  };
  const safeText = (minWords = 1, maxWords = 5): string => array(minWords, maxWords, () => word()).join(' ');

  return { next, int, bool, pick, array, shuffle, word, safeText };
}

function formatWitness(value: unknown): string {
  try {
    const raw = JSON.stringify(value);
    if (!raw) return String(value);
    return raw.length > 600 ? `${raw.slice(0, 600)}... (truncated)` : raw;
  } catch {
    return String(value);
  }
}

export function forAllSync<T>(
  label: string,
  opts: { seed?: number; runs?: number },
  gen: (rng: Rng) => T,
  check: (value: T, runIndex: number) => void,
): void {
  const seed = opts.seed ?? 0x51a7f00d;
  const runs = opts.runs ?? 80;
  const rng = createRng(seed);
  for (let i = 0; i < runs; i++) {
    const sample = gen(rng);
    try {
      check(sample, i);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      assert.fail(`[${label}] failed at seed=${seed}, run=${i}: ${detail}\nWitness: ${formatWitness(sample)}`);
    }
  }
}

export async function forAll<T>(
  label: string,
  opts: { seed?: number; runs?: number },
  gen: (rng: Rng) => T,
  check: (value: T, runIndex: number) => void | Promise<void>,
): Promise<void> {
  const seed = opts.seed ?? 0x51a7f00d;
  const runs = opts.runs ?? 80;
  const rng = createRng(seed);
  for (let i = 0; i < runs; i++) {
    const sample = gen(rng);
    try {
      await check(sample, i);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      assert.fail(`[${label}] failed at seed=${seed}, run=${i}: ${detail}\nWitness: ${formatWitness(sample)}`);
    }
  }
}
