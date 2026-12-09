import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AnsiView } from '../src/core/ansi.ts';
import { cleanQuery, countLabel, createScanner, FILTER_SHOW, makeMatcher, MAX_QUERY, visibleRows } from '../src/core/filter.ts';
import { findLinks } from '../src/core/links.ts';

const scan = (lines, q, budget = 1e9) => { const s = createScanner(q); s.run(lines.length, (i) => lines[i], budget); return s.matches; };
const Q = (text, cs = false) => ({ text, cs });

// ---- matching -------------------------------------------------------------------------------------------------------------------

test('matcher: case-insensitive by default, case-sensitive on request, plain substring', () => {
  const m = makeMatcher(Q('error'));
  assert.deepEqual(['An ERROR here', 'error', 'Errors', 'no', 'err or', ''].map(m), [true, true, true, false, false, false]);
  const c = makeMatcher(Q('Error', true));
  assert.deepEqual(['An ERROR', 'Error 5', 'error'].map(c), [false, true, false]);
  assert.equal(makeMatcher(Q('')), null, 'an empty query is no filter');
  const meta = makeMatcher(Q('a.b*c(d)[e]+?^$|\\'));
  assert.equal(meta('xx a.b*c(d)[e]+?^$|\\ yy'), true, 'regex characters are plain characters');
  assert.equal(meta('aXb'), false);
  assert.equal(makeMatcher(Q('12:30'))('at 12:30:45'), true);
  assert.equal(makeMatcher(Q('  x'))('a  x'), true, 'spaces are part of the query');
});

test('matcher: accents, other alphabets, emoji and surrogate pairs', () => {
  assert.equal(makeMatcher(Q('café'))('Failed at CAFÉ'), true);
  assert.equal(makeMatcher(Q('café', true))('Failed at CAFÉ'), false);
  assert.equal(makeMatcher(Q('ΣΑΣ'))('σας'), true, 'Greek');
  assert.equal(makeMatcher(Q('日本'))('こんにちは日本語'), true);
  assert.equal(makeMatcher(Q('😀'))('a 😀 b'), true);
  assert.equal(makeMatcher(Q('😀'))('a 😂 b'), false);
  assert.equal(makeMatcher(Q('\ud83d'))('a 😀 b'), false, 'half of an emoji is not an emoji (the query is made well-formed: U+FFFD)');
  assert.equal(cleanQuery('a\ude00b'), 'a�b');
  assert.equal(makeMatcher(Q('1'))('no letters with case in the query 1'), true);
  assert.equal(makeMatcher(Q('İ'))('İ'), true);
});

test('query: cut to 200 characters without splitting an emoji, line breaks become spaces', () => {
  const q = cleanQuery(`${'a'.repeat(199)}😀😀`);
  assert.ok(q.length <= MAX_QUERY && !/[\ud800-\udbff]$/.test(q));
  assert.equal(cleanQuery('a\nb\r\nc'), 'a b c');
});

// ---- the scan: a whole output, a huge one, hostile lines, in slices, incrementally -----------------------------------------------------

test('scan: finds every matching line of an output far larger than the 2000-line window', () => {
  const lines = Array.from({ length: 50_000 }, (_, i) => (i % 777 === 0 ? `ERROR at ${i}` : `ok ${i}`));
  const hits = scan(lines, Q('error'));
  assert.equal(hits.length, Math.ceil(50_000 / 777));
  assert.equal(hits[0], 0);
  assert.ok(hits.every((h) => h % 777 === 0));
  assert.ok(hits[0] < 50_000 - 2000, 'it finds lines OUTSIDE the last 2000 (the window)');
});

test('scan: 1 million lines in a time budget; matches the same as a plain filter', () => {
  const N = 1_000_000;
  const lines = new Array(N);
  for (let i = 0; i < N; i++) lines[i] = i % 5000 === 3 ? `warning: item ${i} failed` : `line ${i} fine`;
  const t0 = performance.now();
  const s = createScanner(Q('FAILED'));
  const done = s.run(N, (i) => lines[i], 1e9);
  const ms = performance.now() - t0;
  assert.ok(done);
  assert.equal(s.matches.length, N / 5000);
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms for 1 000 000 lines`);
  // an unfiltered pass for comparison
  const t1 = performance.now();
  let c = 0;
  for (let i = 0; i < N; i++) if (lines[i].toLowerCase().includes('failed')) c++;
  assert.equal(c, s.matches.length);
  assert.ok(ms < (performance.now() - t1) * 4 + 50, 'not much slower than the obvious loop');
});

test('scan: lines of 1 MB (and 2 MB worth of them) are not a problem', () => {
  const huge = `${'x'.repeat(1_000_000)}NEEDLE${'y'.repeat(1000)}`;
  const t0 = performance.now();
  assert.deepEqual(scan([huge, 'a', huge], Q('needle')), [0, 2]);
  assert.deepEqual(scan([huge, 'a', huge], Q('needle', true)), [], 'case-sensitive: the text has it in capitals only');
  assert.deepEqual(scan([huge, huge], Q('NEEDLE', true)), [0, 1]);
  assert.deepEqual(scan(['x'.repeat(2_000_000)], Q('zzz')), []);
  assert.ok(performance.now() - t0 < 1000, `${(performance.now() - t0).toFixed(0)} ms`);
});

test('scan: hostile queries and lines cost the same as any others (no regular expression anywhere)', () => {
  const t0 = performance.now();
  const lines = ['a'.repeat(100_000) + '!', '(a+)+$', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa!'];
  for (const q of ['(a+)+$', '(a|aa)+$', '^(a+)+$', '(.*)*x', '[a-z]*[0-9]*!', '\\', '(', '[', 'a{1,99999}']) scan(lines, Q(q));
  assert.deepEqual(scan(lines, Q('(a+)+$')), [1]);
  assert.ok(performance.now() - t0 < 500, `${(performance.now() - t0).toFixed(0)} ms`);
});

test('scan in slices: the budget stops it, the next call goes on from there, and the result is the same as in one go', () => {
  const lines = Array.from({ length: 5000 }, (_, i) => (i % 3 === 0 ? `hit ${i}` : `miss ${i}`));
  let clock = 0;
  const now = () => clock++; // every look at the clock costs one tick
  const s = createScanner(Q('hit'));
  let calls = 0;
  while (!s.run(lines.length, (i) => lines[i], 3, now)) { calls++; assert.ok(s.scanned > 0 && s.scanned < lines.length); assert.ok(calls < 5000); }
  assert.ok(calls > 3, `it was spread over ${calls + 1} slices`);
  assert.deepEqual(s.matches, scan(lines, Q('hit')));
  assert.equal(s.scanned, lines.length);
  // a very long line counts as many: the clock is looked at much sooner
  let looks = 0;
  const s2 = createScanner(Q('q'));
  s2.run(40, () => 'z'.repeat(30_000), 1e9, () => { looks++; return 0; });
  assert.ok(looks >= 15, `${looks}`);
});

test('incremental: a running block is scanned from the first line that changed; the result equals a fresh scan, at every step', () => {
  const lines = [];
  const s = createScanner(Q('error'));
  let seed = 11;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let looked = 0;
  for (let step = 0; step < 400; step++) {
    const from = lines.length;
    const r = rnd();
    if (r < 0.7 || !lines.length) lines.push(rnd() < 0.3 ? `Error ${step}` : `fine ${step}`);
    else if (r < 0.85) lines[lines.length - 1] += rnd() < 0.5 ? ' error!' : ' more'; // the last line grew
    else { const k = Math.floor(rnd() * lines.length); lines[k] = rnd() < 0.5 ? `error redrawn ${step}` : `redrawn ${step}`; s.rewind(k); } // a progress bar redrew an old line
    s.rewind(Math.min(from, Math.max(0, lines.length - 1)));
    const before = s.scanned;
    s.run(lines.length, (i) => { looked++; return lines[i]; }, 1e9);
    assert.ok(s.scanned === lines.length && before <= lines.length);
    assert.deepEqual(s.matches, scan(lines, Q('error')), `step ${step}`);
  }
  assert.ok(looked < lines.length * 40, `${looked} lines looked at for ${lines.length} lines in 400 steps: not quadratic`);
});

test('incremental: following 100 000 appended lines costs the new lines only (linear, not quadratic)', () => {
  const lines = [];
  const s = createScanner(Q('x9'));
  let looked = 0;
  for (let i = 0; i < 100_000; i++) {
    lines.push(`line x${i}`);
    s.rewind(lines.length - 1);
    s.run(lines.length, (k) => { looked++; return lines[k]; }, 1e9);
  }
  assert.ok(looked <= 2 * 100_000 + 10, `${looked}`);
  assert.equal(s.matches.length, scan(lines, Q('x9')).length);
});

test('rewind: forgets matches from that line on, ignores a line past what was scanned, and a restart from 0 starts clean', () => {
  const lines = ['a1', 'b', 'a2', 'a3'];
  const s = createScanner(Q('a'));
  s.run(4, (i) => lines[i], 1e9);
  assert.deepEqual(s.matches, [0, 2, 3]);
  s.rewind(10);
  assert.deepEqual(s.matches, [0, 2, 3]);
  s.rewind(2);
  assert.deepEqual([s.matches, s.scanned], [[0], 2]);
  s.rewind(0);
  assert.deepEqual([s.matches, s.scanned], [[], 0]);
});

// ---- ANSI: it matches the text, and what is drawn keeps its colors and links ----------------------------------------------------------------

test('ansi: the filter matches text that colors cut in the middle; the drawn line keeps its colors and its links', () => {
  const v = new AnsiView();
  v.feed('plain line\n');
  v.feed('an er\x1b[31mror\x1b[0m in \x1b[1mhttps://exa\x1b[0mmple.com/x and src/a.ts:12\n');
  v.feed('other\n');
  const matches = scan(Array.from({ length: v.lineCount() }, (_, i) => v.lineText(i)), Q('ERROR'));
  assert.deepEqual(matches, [1], 'matched across the color change');
  const html = v.lineHtml(1);
  assert.match(html, /color:var\(--a1\)/, 'the red is still there');
  assert.match(html, /font-weight:700/);
  assert.equal((html.match(/class="lk u"/g) ?? []).length, 2, 'the link is drawn in two pieces (a bold and a plain run)');
  assert.equal((html.match(/class="lk p"/g) ?? []).length, 1, 'and the path');
  assert.ok(!/\x1b/.test(v.lineText(1)));
  assert.equal(findLinks(v.lineText(1)).length, 2);
});

test('ansi: touchedFrom says which lines changed since the filter last looked', () => {
  const v = new AnsiView();
  v.feed('one\ntwo\nthr');
  assert.equal(v.touchedFrom, 0);
  v.touchedFrom = Infinity;
  v.feed('ee\n');
  assert.equal(v.touchedFrom, 2, 'the last line grew');
  v.touchedFrom = Infinity;
  v.feed('four\n');
  assert.equal(v.touchedFrom, 3);
  v.touchedFrom = Infinity;
  v.feed('\x1b[2A\rTWO\x1b[K\n');
  assert.equal(v.touchedFrom, 2, 'cursor up and a rewrite');
  v.touchedFrom = Infinity;
  v.feed('\n');
  assert.equal(v.touchedFrom, Infinity, 'a line break alone changes no text');
});

// ---- which rows to draw ------------------------------------------------------------------------------------------------------------------

test('rows: with no context, just the matches; the OLDEST are left out when there are more than the limit, and it says how many', () => {
  const m = Array.from({ length: 5000 }, (_, i) => i * 3);
  const r = visibleRows(m, 15_000, 0, FILTER_SHOW);
  assert.equal(r.rows.length, FILTER_SHOW);
  assert.deepEqual([r.hidden, r.shownMatches], [3000, 2000]);
  assert.equal(r.rows.at(-1).row, 4999 * 3);
  assert.equal(r.rows[0].row, 3000 * 3);
  assert.ok(r.rows.every((x) => x.kind === 'match'));
  assert.deepEqual(visibleRows([], 10, 0, 5), { rows: [], hidden: 0, shownMatches: 0 });
  assert.deepEqual(visibleRows([4], 10, 0, 5).rows, [{ row: 4, kind: 'match' }]);
});

test('rows: context lines around each match, merged when they touch, a gap marker between groups, clipped at both ends', () => {
  const r = visibleRows([2, 4, 20], 30, 2, 1000);
  assert.deepEqual(r.rows.map((x) => (x.kind === 'gap' ? '…' : `${x.kind === 'match' ? 'M' : 'c'}${x.row}`)).join(' '), 'c0 c1 M2 c3 M4 c5 c6 … c18 c19 M20 c21 c22');
  assert.deepEqual(visibleRows([0], 3, 5, 100).rows.map((x) => x.row), [0, 1, 2]);
  assert.deepEqual(visibleRows([2], 3, 5, 100).rows.map((x) => x.row), [0, 1, 2]);
  assert.deepEqual(visibleRows([5, 6], 10, 1, 100).rows.map((x) => x.kind), ['ctx', 'match', 'match', 'ctx']);
  assert.ok(!visibleRows([1, 9], 10, 0, 100).rows.some((x) => x.kind === 'gap'), 'no gap markers without context');
});

test('rows: the limit counts rows (context included): never more than asked, the newest matches first, nothing drawn twice', () => {
  const m = Array.from({ length: 4000 }, (_, i) => i * 10);
  for (const ctx of [0, 2, 5]) {
    for (const limit of [1, 7, 100, 2000, 20_000]) {
      const r = visibleRows(m, 40_000, ctx, limit);
      const rows = r.rows.filter((x) => x.kind !== 'gap').map((x) => x.row);
      assert.ok(rows.length <= Math.max(limit, 2 * ctx + 1), `ctx ${ctx} limit ${limit}: ${rows.length}`);
      assert.equal(new Set(rows).size, rows.length);
      assert.deepEqual(rows, [...rows].sort((a, b) => a - b));
      assert.equal(r.hidden + r.shownMatches, m.length);
      assert.equal(r.rows.filter((x) => x.kind === 'match').length, r.shownMatches);
      assert.equal(rows.at(-1), Math.min(39_999, 39_990 + ctx), 'the newest match is always drawn');
    }
  }
});

test('rows: a huge match list (a million) is handled by looking at the end only', () => {
  const m = Array.from({ length: 1_000_000 }, (_, i) => i);
  const t0 = performance.now();
  const r = visibleRows(m, 1_000_000, 0, FILTER_SHOW);
  assert.equal(r.rows.length, FILTER_SHOW);
  assert.equal(r.hidden, 1_000_000 - FILTER_SHOW);
  assert.ok(performance.now() - t0 < 100, `${(performance.now() - t0).toFixed(0)} ms`);
});

test('label', () => {
  assert.equal(countLabel(12, 3400), '12 of 3,400 lines');
  assert.equal(countLabel(1, 1), '1 of 1 line');
  assert.equal(countLabel(0, 0), '0 of 0 lines');
});
