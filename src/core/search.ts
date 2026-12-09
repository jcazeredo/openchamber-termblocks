// Search across the blocks of ONE tab ("find in blocks"): which lines of which blocks contain the text, in the order they were run, and how to
// step through them. Pure. Works on the stored text of each block (core/filter.ts's matcher, so the same rules: plain text, case-insensitive
// unless asked), so a folded block and lines outside a block's 2000-line window are found like any other. The result list is capped; the
// per-block counts are exact until the cap is reached.

import { makeMatcher, type FilterQuery } from './filter.ts';

export const MAX_HITS = 500;
export const MAX_PER_BLOCK = 100; // no block may take more than this many of the 500 (so one noisy block cannot hide the rest)

export type SearchBlock = { id: number; count: number; lineAt: (i: number) => string };
export type Hit = { id: number; row: number };
export type SearchResult = {
  /** in the order the blocks were run (oldest block first), lines in order: what the arrows step through */
  hits: Hit[];
  /** matches kept per block (only blocks that have any) */
  perBlock: Map<number, number>;
  /** blocks that have MORE matching lines than the ones kept (the per-block cap, or the total cap, cut them): only these get a "+" */
  truncated: Set<number>;
  /** the 500-match limit was reached: the blocks that are older than the last one searched were NOT searched */
  capped: boolean;
  /** how many older blocks were not searched (the total limit or the time budget ran out first) */
  omittedBlocks: number;
  /** the time budget ran out */
  partial: boolean;
};

/**
 * The matches, filled from the NEWEST block backwards (what was just run is what is looked for): each block gives its newest MAX_PER_BLOCK matching lines (it
 * keeps looking one match further to know whether it was cut), until MAX_HITS are collected; older blocks that did not fit are counted in `omittedBlocks`.
 * The list itself is then put in chronological order.
 */
export const searchBlocks = (blocks: readonly SearchBlock[], q: FilterQuery, maxHits = MAX_HITS, budgetMs = 400, now: () => number = () => Date.now(), perBlock = MAX_PER_BLOCK): SearchResult => {
  const out: SearchResult = { hits: [], perBlock: new Map(), truncated: new Set(), capped: false, omittedBlocks: 0, partial: false };
  const test = makeMatcher(q);
  if (!test) return out;
  const t0 = now();
  let n = 0;
  const newestFirst = [...blocks].sort((x, y) => y.id - x.id);
  const groups: Hit[][] = []; // newest block first; each group newest line first
  let total = 0;
  for (let bi = 0; bi < newestFirst.length; bi++) {
    const b = newestFirst[bi]!;
    if (total >= maxHits) { out.capped = true; out.omittedBlocks = newestFirst.length - bi; break; }
    const room = Math.min(perBlock, maxHits - total);
    const mine: Hit[] = [];
    let cut = false;
    for (let i = b.count - 1; i >= 0; i--) {
      const line = b.lineAt(i);
      n += line.length > 20_000 ? 64 : 1;
      if (n >= 128) { n = 0; if (now() - t0 >= budgetMs) { out.partial = true; out.omittedBlocks = newestFirst.length - bi - 1; bi = newestFirst.length; break; } }
      if (!test(line)) continue;
      if (mine.length >= room) { cut = true; break; } // one more than we keep: this block has more
      mine.push({ id: b.id, row: i });
    }
    if (mine.length) {
      groups.push(mine);
      total += mine.length;
      if (cut) out.truncated.add(b.id);
    }
    if (out.partial) break;
  }
  for (let g = groups.length - 1; g >= 0; g--) {
    out.perBlock.set(groups[g]![0]!.id, groups[g]!.length); // (oldest block first, like the hits)
    for (let k = groups[g]!.length - 1; k >= 0; k--) out.hits.push(groups[g]![k]!);
  }
  return out;
};

/** Where the list starts: at the newest hit (what you just ran is what you look for). -1 when there are none. */
export const startIndex = (hits: readonly Hit[]): number => hits.length - 1;

/** One step through the list, wrapping around. `dir` 1 = toward newer, -1 = toward older. */
export const stepIndex = (cur: number, length: number, dir: 1 | -1): number => (length <= 0 ? -1 : cur < 0 ? (dir === 1 ? 0 : length - 1) : (cur + dir + length) % length);

/** The same hit after a new search, if it is still there; else the nearest one at or after it; else the last. */
export const keepIndex = (old: Hit | undefined, hits: readonly Hit[]): number => {
  if (!hits.length) return -1;
  if (!old) return hits.length - 1;
  const at = hits.findIndex((h) => h.id > old.id || (h.id === old.id && h.row >= old.row));
  return at === -1 ? hits.length - 1 : at;
};

/** "3 of 17 · 4 blocks", with "+" where the list was cut and a plain sentence about what was left out. */
export const hitsLabel = (cur: number, r: SearchResult): string => {
  if (!r.hits.length) return r.omittedBlocks > 0 ? `No match in the newest blocks · ${r.omittedBlocks} older not searched` : 'No match';
  const cut = r.truncated.size > 0 || r.capped || r.partial;
  const parts = [`${cur + 1} of ${r.hits.length.toLocaleString('en-US')}${cut ? '+' : ''}`, `${r.perBlock.size} ${r.perBlock.size === 1 ? 'block' : 'blocks'}`];
  if (r.truncated.size > 0) parts.push(`newest ${MAX_PER_BLOCK} per block`);
  if (r.omittedBlocks > 0) parts.push(`${r.omittedBlocks} older ${r.omittedBlocks === 1 ? 'block' : 'blocks'} not searched`);
  return parts.join(' · ');
};
