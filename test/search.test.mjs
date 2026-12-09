import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AnsiView } from '../src/core/ansi.ts';
import { COMPACT_KEY, insertBefore, MAX_PINS, parseCompact, parsePins, PINS_KEY, pinSection, prunePins, serializeCompact, serializePins } from '../src/core/pins.ts';
import { hitsLabel, keepIndex, MAX_HITS, searchBlocks, startIndex, stepIndex } from '../src/core/search.ts';

const block = (id, lines) => ({ id, count: lines.length, lineAt: (i) => lines[i] });
const Q = (text, cs = false) => ({ text, cs });

// ---- search across blocks ---------------------------------------------------------------------------------------------------------------

test('search: hits in order (oldest block first), per-block counts, blocks without hits left out', () => {
  const r = searchBlocks([block(3, ['x', 'Error b']), block(1, ['error a', 'ok', 'ERROR c']), block(2, ['fine'])], Q('error'));
  assert.deepEqual(r.hits, [{ id: 1, row: 0 }, { id: 1, row: 2 }, { id: 3, row: 1 }]);
  assert.deepEqual([...r.perBlock], [[1, 2], [3, 1]]);
  assert.deepEqual([r.capped, r.partial], [false, false]);
  assert.deepEqual(searchBlocks([block(1, ['a'])], Q('')).hits, [], 'an empty query finds nothing');
  assert.deepEqual(searchBlocks([], Q('x')).hits, []);
  assert.deepEqual(searchBlocks([block(1, ['Error'])], Q('error', true)).hits, []);
});

test('search: uses the STORED text: folded blocks and lines outside any window are found, colors do not hide a match', () => {
  const v = new AnsiView();
  let text = '';
  for (let i = 0; i < 6000; i++) text += i === 17 ? 'needle \x1b[31mhere\x1b[0m\n' : `line ${i}\n`;
  v.feed(text);
  const r = searchBlocks([{ id: 9, count: v.lineCount(), lineAt: (i) => v.lineText(i) }], Q('needle here'));
  assert.deepEqual(r.hits, [{ id: 9, row: 17 }], 'line 17 of 6000: far outside the last 2000');
});

test('search: the limit is filled from the NEWEST block (regression: 3 blocks of 400 "needle" lines + a last block with one)', () => {
  const noisy = (id) => block(id, Array.from({ length: 400 }, (_, i) => `needle ${id}-${i}`));
  const r = searchBlocks([noisy(1), noisy(2), noisy(3), block(4, ['x', 'needle LAST-BLOCK-ONLY'])], Q('needle'));
  assert.ok(r.hits.some((h) => h.id === 4), 'the newest block is in');
  assert.deepEqual(r.hits.at(-1), { id: 4, row: 1 });
  assert.equal(startIndex(r.hits), r.hits.length - 1);
  assert.deepEqual([...r.perBlock], [[1, 100], [2, 100], [3, 100], [4, 1]], 'oldest first; no block takes more than 100');
  assert.deepEqual([...r.truncated].sort(), [1, 2, 3], 'only the cut blocks, not block 4 and not an exact fit');
  assert.equal(r.capped, false);
  assert.equal(r.omittedBlocks, 0);
  // in a cut block the NEWEST lines are kept, in order
  assert.deepEqual(r.hits.filter((h) => h.id === 1).map((h) => h.row), Array.from({ length: 100 }, (_, i) => 300 + i));
  assert.match(hitsLabel(0, r), /newest 100 per block/);
});

test('search: 200 blocks x 5000 matching lines: 500 results from the NEWEST five blocks, older blocks said to be left out, still in chronological order', () => {
  const blocks = Array.from({ length: 200 }, (_, b) => block(b + 1, Array(5000).fill('error again')));
  const r = searchBlocks(blocks, Q('error'));
  assert.equal(r.hits.length, MAX_HITS);
  assert.deepEqual([...r.perBlock.keys()], [196, 197, 198, 199, 200]);
  assert.equal(r.capped, true);
  assert.equal(r.omittedBlocks, 195);
  assert.equal(startIndex(r.hits), 499);
  assert.deepEqual(r.hits[499], { id: 200, row: 4999 });
  assert.deepEqual(r.hits.map((h) => h.id), [...r.hits.map((h) => h.id)].sort((a, b) => a - b), 'chronological');
  assert.match(hitsLabel(499, r), /^500 of 500\+ · 5 blocks · newest 100 per block · 195 older blocks not searched$/);
});

test('search: a match only in the LAST of 200 blocks is found; an exact fit is not marked cut', () => {
  const blocks = Array.from({ length: 200 }, (_, b) => block(b + 1, b === 199 ? ['needle here'] : Array(5000).fill('x')));
  const r = searchBlocks(blocks, Q('needle'));
  assert.deepEqual(r.hits, [{ id: 200, row: 0 }]);
  assert.equal(r.truncated.size, 0);
  assert.equal(r.omittedBlocks, 0);
  const exact = searchBlocks([block(1, Array(100).fill('a')), block(2, Array(101).fill('a'))], Q('a'));
  assert.deepEqual([...exact.perBlock], [[1, 100], [2, 100]]);
  assert.deepEqual([...exact.truncated], [2], 'block 1 has exactly 100: not cut; block 2 has 101: cut');
});

test('search: the per-block cap and the total cap together; counts are exact until a block is cut', () => {
  const blocks = Array.from({ length: 20 }, (_, b) => block(b + 1, Array(30).fill('hit')));
  const r = searchBlocks(blocks, Q('hit'), 500, 400, undefined, 10);
  assert.equal(r.hits.length, 200);
  assert.equal(r.truncated.size, 20);
  const few = searchBlocks(blocks, Q('hit'), 45, 400, undefined, 20);
  assert.equal(few.hits.length, 45);
  assert.deepEqual([...few.perBlock], [[18, 5], [19, 20], [20, 20]].map(([id, n]) => [id, n]));
  assert.equal(few.capped, true);
  assert.equal(few.omittedBlocks, 17);
  assert.equal(searchBlocks([block(1, Array(5000).fill('match'))], Q('match'), 10).hits.length, 10);
  assert.deepEqual(searchBlocks([block(1, ['a'])], Q('')).hits, []);
});

test('search: a time budget gives a partial result (the newest blocks first) and says how many were not looked at', () => {
  const blocks = Array.from({ length: 50 }, (_, b) => block(b + 1, Array(5000).fill('nothing')));
  let t = 0;
  const p = searchBlocks(blocks, Q('zzz'), 500, 5, () => t++);
  assert.equal(p.partial, true);
  assert.ok(p.omittedBlocks > 0 && p.omittedBlocks < 50);
  const q = searchBlocks([block(1, ['zzz']), ...Array.from({ length: 49 }, (_, b) => block(b + 2, Array(5000).fill('n')))], Q('zzz'), 500, 5, () => { t += 1; return t; });
  assert.equal(q.partial, true);
});

test('search: 200 blocks, a million lines, within a time budget', () => {
  const blocks = Array.from({ length: 200 }, (_, b) => block(b + 1, Array.from({ length: 5000 }, (_, i) => (i === 4999 ? `found in ${b}` : `x ${i}`))));
  const t0 = performance.now();
  const r = searchBlocks(blocks, Q('FOUND IN 1'), MAX_HITS, 5000);
  assert.ok(performance.now() - t0 < 1500, `${(performance.now() - t0).toFixed(0)} ms`);
  assert.equal(r.partial, false);
  assert.equal(r.hits.length, 111, '1, 10-19 and 100-199');
});

test('search: stepping wraps, starts at the newest hit, and keeps its place when the results are refreshed', () => {
  const hits = [{ id: 1, row: 2 }, { id: 1, row: 9 }, { id: 4, row: 0 }];
  assert.equal(startIndex(hits), 2);
  assert.equal(startIndex([]), -1);
  assert.equal(stepIndex(2, 3, 1), 0, 'past the newest: back to the oldest');
  assert.equal(stepIndex(0, 3, -1), 2);
  assert.equal(stepIndex(1, 3, 1), 2);
  assert.equal(stepIndex(-1, 3, 1), 0);
  assert.equal(stepIndex(-1, 3, -1), 2);
  assert.equal(stepIndex(0, 0, 1), -1);
  assert.equal(keepIndex({ id: 1, row: 9 }, hits), 1);
  assert.equal(keepIndex({ id: 1, row: 5 }, hits), 1, 'gone: the next one');
  assert.equal(keepIndex({ id: 9, row: 0 }, hits), 2, 'past the end: the last');
  assert.equal(keepIndex(undefined, hits), 2);
  assert.equal(keepIndex({ id: 1, row: 1 }, []), -1);
});

test('search: the label', () => {
  const r = searchBlocks([block(1, ['a', 'a']), block(2, ['a'])], Q('a'));
  assert.equal(hitsLabel(0, r), '1 of 3 · 2 blocks');
  assert.equal(hitsLabel(-1, searchBlocks([block(1, ['b'])], Q('a'))), 'No match');
  assert.equal(hitsLabel(0, searchBlocks([block(1, Array(600).fill('a'))], Q('a'))), '1 of 100+ · 1 block · newest 100 per block');
});

// ---- pinned blocks --------------------------------------------------------------------------------------------------------------------------

test('pins: saved per tab with the store id; another boot or a broken value carries nothing over; gone blocks are dropped', () => {
  const pins = new Map([['s1', new Set([5, 2, 9])], ['s2', new Set([1])], ['s3', new Set([4])]]);
  const live = new Map([['s1', [1, 2, 5, 7]], ['s2', [1]]]);
  const saved = serializePins(pins, live, 77);
  assert.deepEqual(saved, { v: 1, boot: 77, sessions: { s1: [2, 5], s2: [1] } }, '9 is gone; s3 has no tab any more');
  assert.deepEqual([...parsePins(saved, 77)].map(([k, v]) => [k, [...v]]), [['s1', [2, 5]], ['s2', [1]]]);
  assert.equal(parsePins(saved, 78).size, 0, 'the service started something new: block ids mean other blocks');
  assert.equal(parsePins(saved, null).size, 0);
  assert.equal(PINS_KEY, 'pins1');
});

test('pins: bad input is ignored, never an error', () => {
  for (const bad of [undefined, null, 5, 'x', [], {}, { v: 2, boot: 1, sessions: {} }, { v: 1, boot: 1 }, { v: 1, boot: 1, sessions: 3 }, { v: 1, boot: 1, sessions: { s1: 'x' } }, { v: 1, boot: 1, sessions: { 'not a session': [1] } }, { v: 1, boot: 1, sessions: { s1: [0, -1, 1.5, NaN, 'a', null, 1e12] } }]) {
    assert.equal(parsePins(bad, 1).size, 0, JSON.stringify(bad));
  }
  assert.deepEqual([...parsePins({ v: 1, boot: 1, sessions: { s1: [3, 3, 'x', 4] } }, 1).get('s1')], [3, 4], 'duplicates and junk in a list are dropped');
});

test('pins: never more than MAX_PINS in all, the newest kept', () => {
  const ids = Array.from({ length: 300 }, (_, i) => i + 1);
  const saved = serializePins(new Map([['s1', new Set(ids)]]), new Map([['s1', ids]]), 1);
  assert.equal(saved.sessions.s1.length, MAX_PINS);
  assert.equal(Math.max(...saved.sessions.s1), 300);
  assert.equal(Math.min(...saved.sessions.s1), 300 - MAX_PINS + 1);
  const big = { v: 1, boot: 1, sessions: { s1: ids, s2: ids } };
  assert.equal([...parsePins(big, 1).values()].reduce((n, s) => n + s.size, 0), MAX_PINS);
});

test('pins: where a block goes back to in the list (keeps the order the blocks were run)', () => {
  assert.equal(insertBefore([1, 2, 5, 8], 3), 5);
  assert.equal(insertBefore([1, 2], 3), null);
  assert.equal(insertBefore([], 3), null);
  assert.equal(insertBefore([4, 6], 1), 4);
});

test('compact: a view setting with its own key', () => {
  assert.equal(COMPACT_KEY, 'compact1');
  assert.equal(parseCompact(serializeCompact(true)), true);
  assert.equal(parseCompact(serializeCompact(false)), false);
  for (const bad of [undefined, null, 1, 'on', {}, { v: 1 }, { v: 1, on: 'yes' }, { v: 2, on: true }]) assert.equal(parseCompact(bad), false, JSON.stringify(bad));
});

test('pins: when the service drops blocks (its limit of 200, Clear, restart) the pinned set follows and the section heading with it', () => {
  const pins = new Set([3, 7, 9]);
  const live = new Map([[7, 1], [9, 1], [10, 1]]);
  assert.deepEqual(prunePins(pins, live), [3]);
  assert.deepEqual([...pins], [7, 9]);
  assert.deepEqual(pinSection(pins.size), { label: 'Pinned · 2', visible: true });
  assert.deepEqual(prunePins(pins, new Map()), [7, 9]);
  assert.deepEqual(pinSection(pins.size), { label: 'Pinned', visible: false }, 'an empty section is hidden, never an old count');
  assert.deepEqual(prunePins(new Set(), new Map()), []);
  assert.deepEqual(pinSection(1), { label: 'Pinned · 1', visible: true });
});
