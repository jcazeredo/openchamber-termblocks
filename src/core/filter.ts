// The per-block filter ("show only the lines that contain ..."): the matching, the incremental scan and the choice of which lines to draw.
// Pure: no DOM, no clock of its own (the caller passes one), so all of it is tested in node.
//
// What it works on: the block's STORED text, line by line, with no ANSI in it (AnsiView.lineText), never the lines on screen: so it finds a match
// that is far outside the 2000-line window, and it matches text that a color change cuts in the middle ("er\x1b[31mror"). The panel draws the matching
// lines with their colors and links (AnsiView.lineHtml).
//
// What it is NOT: a regular-expression filter. JavaScript has no linear-time regex engine, and a pattern like (a+)+$ on a 1 MB line would freeze
// the panel; a safe subset would be a second feature. So the query is plain text: a substring, case-insensitive unless asked otherwise.
// (Case-insensitive means `toLowerCase()` on both sides: good for any alphabet with plain case pairs; it does not fold ß/SS or dotless i.)
//
// Cost: one pass over the lines, `includes` on each, in slices of a few milliseconds that the caller spreads over timers; a block that is still
// running is scanned from the first line that changed, never from the start (see Scanner.rewind), so following a long output costs
// the new lines only.

import { safeHead, wellFormed } from './text.ts';

export const MAX_QUERY = 200; // characters of the query
export const FILTER_SHOW = 2000; // rows drawn for a filter (the same size as the normal window of a block)
export const FILTER_SHOW_ALL = 20_000; // rows drawn after "show more"
export const CONTEXT_CHOICES = [0, 2, 5] as const; // lines before and after each match

export type FilterQuery = { text: string; cs: boolean };

/** The query as it is used: well-formed, at most MAX_QUERY characters (cut where no emoji is split). Empty = no filter. */
export const cleanQuery = (text: string): string => {
  const t = wellFormed(text.replace(/[\r\n]+/g, ' '));
  return t.length > MAX_QUERY ? safeHead(t, MAX_QUERY) : t;
};

export type Matcher = (line: string) => boolean;

/** The test for one line of text; null when the query is empty (nothing to filter by). */
export const makeMatcher = (q: FilterQuery): Matcher | null => {
  const text = cleanQuery(q.text);
  if (text === '') return null;
  if (q.cs) return (line) => line.length >= text.length && line.includes(text);
  const needle = text.toLowerCase();
  if (needle === needle.toUpperCase()) return (line) => line.length >= needle.length && line.includes(needle); // no letters with case in it: nothing to fold
  return (line) => line.toLowerCase().includes(needle); // (no length shortcut: lower-casing can make a line longer, e.g. İ)
};

export type Scanner = {
  /** line numbers (0-based) that match, ascending */
  readonly matches: number[];
  /** lines [0, scanned) have been looked at */
  readonly scanned: number;
  /** lines from `from` on may have changed (a progress bar redrawn, the last line grew): forget what was decided for them */
  rewind: (from: number) => void;
  /** Looks at lines until `count`, or until about `budgetMs` have passed; true when it has reached `count`. */
  run: (count: number, lineAt: (i: number) => string, budgetMs: number, now?: () => number) => boolean;
};

export const createScanner = (q: FilterQuery): Scanner => {
  const test = makeMatcher(q);
  const matches: number[] = [];
  let scanned = 0;
  return {
    matches,
    get scanned() { return scanned; },
    rewind: (from) => {
      if (!(from < scanned)) return;
      scanned = Math.max(0, from);
      while (matches.length && matches[matches.length - 1]! >= scanned) matches.pop();
    },
    run: (count, lineAt, budgetMs, now = () => Date.now()) => {
      if (!test) { scanned = count; return true; }
      const t0 = now();
      let i = scanned;
      let n = 0;
      for (; i < count; i++) {
        const line = lineAt(i);
        if (test(line)) matches.push(i);
        n += line.length > 20_000 ? 64 : 1; // a very long line counts as many: look at the clock sooner
        if (n >= 128) { n = 0; if (now() - t0 >= budgetMs) { i++; break; } }
      }
      scanned = Math.min(i, count);
      return scanned >= count;
    },
  };
};

export type Row = { row: number; kind: 'match' | 'ctx' | 'gap' };
export type Shown = {
  /** what to draw, in order; a 'gap' row stands for "lines left out" between two groups (only when there is context) */
  rows: Row[];
  /** matches that are not drawn (the OLDEST ones: the end of an output is what a running block is about) */
  hidden: number;
  shownMatches: number;
};

/**
 * Which rows to draw for these matches: the last matches (and `context` lines around each, merged), at most `limit` rows in all. A match is never
 * drawn without the matches that come after it: when there is not room for all, it is the oldest that are left out, and `hidden` says how many.
 */
export const visibleRows = (matches: readonly number[], count: number, context: number, limit: number): Shown => {
  const ctx = Math.max(0, Math.floor(context));
  const cap = Math.max(1, limit);
  if (!matches.length) return { rows: [], hidden: 0, shownMatches: 0 };
  // Ranges, newest first. [lo, hi] inclusive; ranges closer than one line merge.
  const ranges: Array<[number, number]> = [];
  let used = 0;
  let kept = 0;
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i]!;
    const lo = Math.max(0, m - ctx);
    const hi = Math.min(count - 1, m + ctx);
    const last = ranges[ranges.length - 1];
    let add: number;
    if (last && hi >= last[0] - 1) add = Math.max(0, last[0] - lo); // overlaps or touches the one after it
    else add = hi - lo + 1;
    if (used + add > cap && kept > 0) break;
    if (last && hi >= last[0] - 1) last[0] = Math.min(last[0], lo); else ranges.push([lo, hi]);
    used += add;
    kept++;
  }
  const mine = new Set<number>();
  for (let i = matches.length - kept; i < matches.length; i++) mine.add(matches[i]!);
  const rows: Row[] = [];
  for (let r = ranges.length - 1; r >= 0; r--) {
    const [lo, hi] = ranges[r]!;
    if (ctx > 0 && rows.length) rows.push({ row: -1, kind: 'gap' });
    for (let k = lo; k <= hi; k++) rows.push({ row: k, kind: mine.has(k) ? 'match' : 'ctx' });
  }
  return { rows, hidden: matches.length - kept, shownMatches: kept };
};

/** "12 of 3,400 lines" (matching lines of all the lines). */
export const countLabel = (matched: number, total: number): string => `${matched.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} ${total === 1 ? 'line' : 'lines'}`;
