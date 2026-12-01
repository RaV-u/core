import { compareIds } from './ids.js';

export interface SampleOptions {
  seed: string;
  size?: number;
  percent?: number;
}

// fnv-1a, to turn the seed text into a number
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// small seeded generator. good enough to pick a monitoring sample, not for secrets
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// the same seed and the same ids always give the same sample, whatever order
// the ids arrive in, so a donor can re-run it and check
export function sampleIds(ids: readonly string[], opts: SampleOptions): string[] {
  if ((opts.size === undefined) === (opts.percent === undefined)) {
    throw new RangeError('give either size or percent');
  }

  const pool = [...new Set(ids)].sort(compareIds);
  let count: number;
  if (opts.size !== undefined) {
    if (!Number.isInteger(opts.size) || opts.size < 0) {
      throw new RangeError('size must be a whole number of 0 or more');
    }
    count = Math.min(opts.size, pool.length);
  } else {
    const percent = opts.percent as number;
    if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
      throw new RangeError('percent must be a whole number from 1 to 100');
    }
    count = Math.floor((percent * pool.length + 99) / 100);
  }

  const random = mulberry32(hash(opts.seed));
  for (let i = pool.length - 1; i > pool.length - 1 - count; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
  }
  return pool.slice(pool.length - count).sort(compareIds);
}
