import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseFoldAll, serializeFoldAll, MAX_KEPT } from '../src/core/collapse.ts';
import {
  autoName, BLOCK_CHARS, capsFor, limitMessage, MAX_SESSIONS, NAME_MAX, needsReattach, normalizeName, parseTabs, pickActiveAfterClose, serializeTabs,
  TOTAL_BLOCKS, TOTAL_CHARS, tabState,
} from '../src/core/sessions.ts';

test('caps: the totals are shared evenly; one session gets everything', () => {
  assert.deepEqual(capsFor(1), { blocks: 200, chars: 6_000_000, blockChars: 1_000_000 });
  assert.deepEqual(capsFor(2), { blocks: 100, chars: 3_000_000, blockChars: 1_000_000 });
  assert.deepEqual(capsFor(3), { blocks: 66, chars: 2_000_000, blockChars: 1_000_000 });
  assert.deepEqual(capsFor(8), { blocks: 25, chars: 750_000, blockChars: 750_000 }, 'one block never exceeds its session share');
});

test('caps: the sum over all sessions never goes above the totals, for 1..8 sessions', () => {
  for (let n = 1; n <= MAX_SESSIONS; n++) {
    const c = capsFor(n);
    assert.ok(c.blocks * n <= TOTAL_BLOCKS && c.chars * n <= TOTAL_CHARS, `${n} sessions`);
    assert.ok(c.blockChars <= BLOCK_CHARS && c.blockChars <= c.chars && c.blocks >= 1);
  }
});

test('caps: nonsense counts are treated as one session', () => {
  for (const bad of [0, -3, NaN, 0.4]) assert.deepEqual(capsFor(bad), capsFor(1));
  assert.equal(capsFor(2.9).blocks, 100, 'a fractional count rounds down');
});

test('the limit message names the number', () => {
  assert.match(limitMessage(), /Limit of 8 sessions/);
  assert.match(limitMessage(3), /3/);
});

test('active tab after closing: another tab closing keeps the active one', () => {
  assert.equal(pickActiveAfterClose(['s1', 's2', 's3'], 's1', 's3'), 's3');
  assert.equal(pickActiveAfterClose(['s1', 's2', 's3'], 's3', 's1'), 's1');
});

test('active tab after closing: closing the active one picks the right neighbour, else the left', () => {
  assert.equal(pickActiveAfterClose(['s1', 's2', 's3'], 's2', 's2'), 's3');
  assert.equal(pickActiveAfterClose(['s1', 's2', 's3'], 's1', 's1'), 's2');
  assert.equal(pickActiveAfterClose(['s1', 's2', 's3'], 's3', 's3'), 's2');
});

test('active tab after closing: the last tab leaves nothing (the caller opens a fresh one); strange input is safe', () => {
  assert.equal(pickActiveAfterClose(['s1'], 's1', 's1'), null);
  assert.equal(pickActiveAfterClose(['s1', 's2'], 's9', 's1'), 's1', 'unknown tab closing: nothing changes');
  assert.equal(pickActiveAfterClose(['s1', 's2'], 's9', null), 's1');
  assert.equal(pickActiveAfterClose(['s1', 's2'], 's1', null), 's2');
});

test('tab state comes from the blocks: spinning while something runs, red when the last finished command failed', () => {
  const done = (exit) => ({ state: 'done', exit });
  assert.deepEqual(tabState([]), { busy: false, failed: false });
  assert.deepEqual(tabState([done(0), done(0)]), { busy: false, failed: false });
  assert.deepEqual(tabState([done(0), done(2)]), { busy: false, failed: true });
  assert.deepEqual(tabState([done(2), done(0)]), { busy: false, failed: false }, 'only the LAST finished command counts');
  assert.deepEqual(tabState([done(0), { state: 'running', exit: null }]), { busy: true, failed: false });
  assert.deepEqual(tabState([done(1), { state: 'pending', exit: null }]), { busy: true, failed: true }, 'running now, the previous one failed');
  assert.deepEqual(tabState([done(130)]), { busy: false, failed: true }, 'an interrupted command is a failure');
});

test('names: collapsed whitespace, cut, empty means automatic', () => {
  assert.equal(normalizeName('  my   build  '), 'my build');
  assert.equal(normalizeName('x'.repeat(100)), 'x'.repeat(NAME_MAX));
  assert.equal(normalizeName('   '), null);
  assert.equal(normalizeName(42), null);
  assert.equal(autoName('~/code/myapp'), 'myapp');
  assert.equal(autoName('~'), '~');
  assert.equal(autoName('/'), '/');
});

test('tab names and the active tab round-trip, only for live sessions, and are dropped on another boot', () => {
  const saved = serializeTabs(new Map([['s1', 'build'], ['s2', 'logs'], ['s7', 'gone']]), ['s1', 's2'], 's2', 55);
  assert.deepEqual(saved, { v: 1, boot: 55, names: { s1: 'build', s2: 'logs' }, active: 's2' });
  const back = parseTabs(JSON.parse(JSON.stringify(saved)), 55);
  assert.deepEqual([...back.names], [['s1', 'build'], ['s2', 'logs']]);
  assert.equal(back.active, 's2');
  assert.equal(parseTabs(saved, 56).names.size, 0, 'service restarted');
  assert.equal(parseTabs(saved, 56).active, null);
  assert.equal(parseTabs({ v: 1, boot: 1, names: { s1: '  ', x: 'bad' }, active: 'nope' }, 1).names.size, 0, 'junk is ignored');
  assert.equal(serializeTabs(new Map(), ['s1'], 's9', 1).active, null, 'the active tab must exist');
});

test('fold state is kept per session, only for live blocks, and an old-format value is ignored', () => {
  const folds = new Map([['s1', new Map([[1, true], [2, false], [9, true]])], ['s2', new Map([[4, true]])], ['s3', new Map([[1, true]])]]);
  const live = new Map([['s1', [1, 2]], ['s2', [4]]]);
  const saved = serializeFoldAll(folds, live, 7);
  assert.deepEqual(saved, { v: 2, boot: 7, sessions: { s1: { 1: 1, 2: 0 }, s2: { 4: 1 } } });
  const back = parseFoldAll(JSON.parse(JSON.stringify(saved)), 7);
  assert.deepEqual([...back.get('s1')], [[1, true], [2, false]]);
  assert.deepEqual([...back.get('s2')], [[4, true]]);
  assert.equal(parseFoldAll(saved, 8).size, 0, 'another boot');
  assert.equal(parseFoldAll({ boot: 7, items: { 1: 1 } }, 7).size, 0, 'the first version of the key is not migrated');
});

test('fold state across sessions never keeps more than MAX_KEPT blocks in total', () => {
  const ids = Array.from({ length: 150 }, (_, i) => i + 1);
  const folds = new Map([['s1', new Map(ids.map((i) => [i, true]))], ['s2', new Map(ids.map((i) => [i, true]))]]);
  const saved = serializeFoldAll(folds, new Map([['s1', ids], ['s2', ids]]), 1);
  const n = Object.values(saved.sessions).reduce((a, s) => a + Object.keys(s).length, 0);
  assert.equal(n, MAX_KEPT);
  assert.equal(Object.keys(saved.sessions.s1).length, 150);
  assert.equal(Object.keys(saved.sessions.s2).length, 50);
});

test('reattach: when the service lists no session, or another boot than the one the panel knew', () => {
  const known = { known: true, boot: 100 };
  assert.equal(needsReattach({ boot: 100, count: 3 }, known), false, 'normal poll');
  assert.equal(needsReattach({ boot: 200, count: 0 }, known), true, 'restarted, nobody attached yet');
  assert.equal(needsReattach({ boot: 200, count: 1 }, known), true, 'restarted and somebody already attached: still start over');
  assert.equal(needsReattach({ boot: 100, count: 0 }, known), true, 'an empty list is never something to show');
  assert.equal(needsReattach({ boot: 100, count: 2 }, { known: false, boot: null }), false, 'before the first sync every boot is new, not a restart');
  assert.equal(needsReattach({ boot: 100, count: 0 }, { known: false, boot: null }), true);
});
