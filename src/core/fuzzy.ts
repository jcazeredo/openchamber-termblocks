// Fuzzy search for Ctrl-R over the command history. Pure, no dependencies.
//
// A query matches a command when its characters appear in the command in the same order (a subsequence), ignoring case. Among the
// possible ways to lay the query over the command the best one is chosen (dynamic programming, the algorithm of the "fzy"
// matcher): a match at the start of the command or of a word (after space, / - _ . :) scores more, so does a match right after the
// previous one, and gaps cost a little. Results are ordered by score; equal scores keep the order of the input, which is newest
// first, so the more recent command wins a tie.
//
// Characters are compared by CODE POINT, not by UTF-16 unit: an emoji is one character, never two halves that could match halves of
// other emoji. `positions` are UTF-16 indexes of the first unit of each matched character (what the panel needs to draw the
// highlight; highlightParts marks both units of a pair).
//
// Speed (5000 commands per keystroke is the target): the searcher prepares every command once (lowercase code arrays, cut to the
// first MAX_MATCH_CHARS characters), checks "are all the query's letters there, in order" with a tight loop before scoring anything,
// scores only inside the span where a match can happen, reuses typed arrays, and when the query only grew by a few letters it
// starts from the commands that matched the shorter query (every match of "gps" also matches "gp").

export type FuzzyMatch = { score: number; positions: number[] };
export type FuzzyResult = { index: number; text: string; score: number; positions: number[] };

const SCORE_GAP_LEADING = -0.005;
const SCORE_GAP_TRAILING = 0; // unlike fzy: the length of what follows the match does not count, so recency decides between equal matches
const SCORE_GAP_INNER = -0.01;
const SCORE_MATCH_CONSECUTIVE = 1.0;
const SCORE_MATCH_SLASH = 0.9;
const SCORE_MATCH_WORD = 0.8;
const SCORE_MATCH_CAPITAL = 0.7;
const SCORE_MATCH_DOT = 0.6;
const NEG = -Infinity;

/** A command is matched on its first MAX_MATCH_CHARS characters only (a pasted script is not something to search by letters). */
export const MAX_MATCH_CHARS = 256;
export const MAX_QUERY_CHARS = 64;
const CACHE_QUERIES = 24;

// ---- preparing text ---------------------------------------------------------------------------------------------------------

type Prepared = {
  low: Int32Array; // lowercased code points (what is compared)
  orig: Int32Array; // as they are (case matters for the camel-case bonus)
  n: number;
  /** UTF-16 index of the first unit of each character; null when every character is one unit (the usual case) */
  starts: Int32Array | null;
};

const lowerCache = new Map<number, number>();
const lowerCp = (cp: number): number => {
  if (cp < 128) return cp >= 65 && cp <= 90 ? cp + 32 : cp;
  let r = lowerCache.get(cp);
  if (r === undefined) {
    const ch = String.fromCodePoint(cp);
    const l = ch.toLowerCase();
    const first = l.codePointAt(0)!;
    r = l === ch || l.length !== (first > 0xffff ? 2 : 1) ? cp : first; // "İ" lowercases to two characters: keep it as it is
    if (lowerCache.size < 4096) lowerCache.set(cp, r);
  }
  return r;
};

const prepare = (s: string, max: number): Prepared => {
  const src = s.length > max * 2 ? s.slice(0, max * 2) : s;
  const cap = Math.min(src.length, max);
  const low = new Int32Array(cap);
  const orig = new Int32Array(cap);
  let starts: number[] | null = null;
  let n = 0;
  for (let i = 0; i < src.length && n < max;) {
    let cp = src.charCodeAt(i);
    let w = 1;
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < src.length) {
      const l = src.charCodeAt(i + 1);
      if (l >= 0xdc00 && l <= 0xdfff) { cp = ((cp - 0xd800) << 10) + (l - 0xdc00) + 0x10000; w = 2; if (!starts) starts = Array.from({ length: n }, (_, k) => k); }
    }
    if (starts) starts.push(i);
    orig[n] = cp;
    low[n] = lowerCp(cp);
    n++;
    i += w;
  }
  return { low, orig, n, starts: starts ? Int32Array.from(starts) : null };
};

const bonusFor = (prev: number, cur: number): number => {
  if (prev === 47) return SCORE_MATCH_SLASH; // /
  if (prev === 45 || prev === 95 || prev === 32 || prev === 58) return SCORE_MATCH_WORD; // - _ space :
  if (prev === 46) return SCORE_MATCH_DOT; // .
  if (prev >= 97 && prev <= 122 && cur >= 65 && cur <= 90) return SCORE_MATCH_CAPITAL; // aB
  return 0;
};

// ---- scoring ------------------------------------------------------------------------------------------------------------------

/** Every query character appears, in order. A tight loop over integers: this runs on every command for every keystroke. */
const isSubsequence = (q: Int32Array, t: Prepared): boolean => {
  const n = q.length;
  if (n > t.n) return false;
  let i = 0;
  const low = t.low;
  for (let j = 0, m = t.n; j < m; j++) if (low[j] === q[i]!) { if (++i === n) return true; }
  return false;
};

let bufD = new Float64Array(0);
let bufM = new Float64Array(0);
let bufB = new Float64Array(0);

/** Best score and the characters it uses (indexes into the prepared text). The caller has checked isSubsequence. */
const best = (q: Int32Array, t: Prepared): { score: number; at: number[] } => {
  const n = q.length;
  const low = t.low;
  let lo = 0;
  while (low[lo] !== q[0]) lo++;
  let hi = t.n - 1;
  while (low[hi] !== q[n - 1]) hi--; // the last place the last letter can be; nothing after it matters (no trailing gap cost)
  const w = hi - lo + 1;
  if (bufD.length < n * w) { bufD = new Float64Array(n * w); bufM = new Float64Array(n * w); }
  if (bufB.length < w) bufB = new Float64Array(w);
  const D = bufD;
  const M = bufM;
  for (let c = 0; c < w; c++) { const j = lo + c; bufB[c] = bonusFor(j === 0 ? 47 : t.orig[j - 1]!, t.orig[j]!); }

  for (let i = 0; i < n; i++) {
    const row = i * w;
    const prow = row - w;
    const qi = q[i]!;
    const gap = i === n - 1 ? SCORE_GAP_TRAILING : SCORE_GAP_INNER;
    let prev = NEG;
    for (let c = 0; c < w; c++) {
      if (qi === low[lo + c]) {
        let s = NEG;
        if (i === 0) s = (lo + c) * SCORE_GAP_LEADING + bufB[c]!;
        else if (c > 0) { const a = M[prow + c - 1]! + bufB[c]!; const b = D[prow + c - 1]! + SCORE_MATCH_CONSECUTIVE; s = a > b ? a : b; }
        D[row + c] = s;
        const ext = prev + gap;
        prev = s > ext ? s : ext;
      } else {
        D[row + c] = NEG;
        prev += gap;
      }
      M[row + c] = prev;
    }
  }

  const at = new Array<number>(n);
  let required = false;
  for (let i = n - 1, c = w - 1; i >= 0; i--) {
    for (; c >= 0; c--) {
      const d = D[i * w + c]!;
      if (d !== NEG && (required || d === M[i * w + c])) {
        required = i > 0 && c > 0 && M[i * w + c] === D[(i - 1) * w + c - 1]! + SCORE_MATCH_CONSECUTIVE;
        at[i] = lo + c--;
        break;
      }
    }
  }
  return { score: M[(n - 1) * w + w - 1]!, at };
};

const toPositions = (t: Prepared, at: readonly number[]): number[] => (t.starts ? at.map((k) => t.starts![k]!) : at.slice());

/** One command against one query: null when it does not match. */
export const fuzzyMatch = (query: string, text: string): FuzzyMatch | null => {
  const q = prepare(query, MAX_QUERY_CHARS);
  if (q.n === 0) return { score: 0, positions: [] };
  const t = prepare(text, MAX_MATCH_CHARS);
  const qc = q.low.subarray(0, q.n);
  if (!isSubsequence(qc, t)) return null;
  const r = best(qc, t);
  return { score: r.score, positions: toPositions(t, r.at) };
};

// ---- searching a list ------------------------------------------------------------------------------------------------------

export type Searcher = {
  /** Up to `limit` matches, best score first; equal scores in list order (newest first). An empty query: the first `limit` items. */
  search: (query: string, limit?: number) => FuzzyResult[];
  size: number;
};

/** Prepares `items` (newest first) once; use the returned `search` for every keystroke. Make a new searcher when the list changes. */
export const createSearcher = (items: readonly string[]): Searcher => {
  const prepared = items.map((s) => prepare(s, MAX_MATCH_CHARS));
  const cache = new Map<string, Int32Array>(); // query -> indexes of the items that contain it as a subsequence

  const search = (query: string, limit = 50): FuzzyResult[] => {
    const q = prepare(query, MAX_QUERY_CHARS);
    if (q.n === 0) return items.slice(0, limit).map((text, index) => ({ index, text, score: 0, positions: [] }));
    const qc = q.low.subarray(0, q.n);
    const key = String.fromCodePoint(...qc);

    // Start from the longest earlier query this one extends: whatever contains "gps" in order also contains "gp".
    let cand: Int32Array | null = null;
    let from = '';
    for (const [k, v] of cache) if (k.length >= from.length && key.startsWith(k)) { cand = v; from = k; }

    const matched: number[] = [];
    const found: { index: number; score: number }[] = [];
    const scan = (idx: number) => {
      const t = prepared[idx]!;
      if (!isSubsequence(qc, t)) return;
      matched.push(idx);
      found.push({ index: idx, score: best(qc, t).score });
    };
    if (cand) for (let k = 0; k < cand.length; k++) scan(cand[k]!);
    else for (let idx = 0; idx < prepared.length; idx++) scan(idx);

    cache.delete(key);
    cache.set(key, Int32Array.from(matched));
    if (cache.size > CACHE_QUERIES) cache.delete(cache.keys().next().value as string);

    found.sort((a, b) => b.score - a.score || a.index - b.index);
    return found.slice(0, limit).map(({ index, score }) => {
      const t = prepared[index]!;
      return { index, text: items[index]!, score, positions: toPositions(t, best(qc, t).at) };
    });
  };
  return { search, size: items.length };
};

/** One-off search (tests, small lists): same as a throwaway searcher. */
export const fuzzySearch = (query: string, items: readonly string[], limit = 50): FuzzyResult[] => createSearcher(items).search(query, limit);

/** The text cut into pieces, each marked as matched or not, for drawing the highlight (positions are UTF-16 indexes; a matched emoji is kept whole). */
export const highlightParts = (text: string, positions: readonly number[]): { text: string; hit: boolean }[] => {
  const parts: { text: string; hit: boolean }[] = [];
  const set = new Set(positions);
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i)!;
    const w = cp > 0xffff ? 2 : 1;
    const hit = set.has(i);
    const piece = text.slice(i, i + w);
    const last = parts[parts.length - 1];
    if (last && last.hit === hit) last.text += piece; else parts.push({ text: piece, hit });
    i += w;
  }
  return parts;
};
