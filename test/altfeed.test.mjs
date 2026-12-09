import assert from 'node:assert/strict';
import { test } from 'node:test';

import xt from '@xterm/headless';

import { readAlt, startAlt } from '../src/core/altscreen.ts';
import { createFeed, isAutoReply, splitReplay } from '../src/panel/altfeed.ts';

const { Terminal } = xt;
const E = '\x1b';
const DA = `${E}[c`; // "who are you?"
const CPR = `${E}[6n`; // "where is the cursor?"

// A headless xterm.js (the same parser and the same answers as the panel's terminal), wired like altterm.ts wires the real one: answers go out only while the feed accepts.
const rig = (opts = {}) => {
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
  const screens = [];
  const feed = createFeed(term, () => screens.push([term.cols, term.rows]));
  const sent = [];
  const naive = [];
  term.onData((d) => { naive.push(d); if (opts.noGate || feed.accepting() || !isAutoReply(d)) sent.push(d); }); // (the panel's rule: altterm.ts)
  const settle = () => new Promise((r) => term.write('', r));
  return { term, feed, sent, naive, settle, screens };
};
const ans = (o) => ({ active: true, gen: 1, seen: 0, from: 0, next: 0, total: 0, data: '', reset: false, ...o });

test('splitReplay: the part below the boundary is a replay, the rest is live; never a split pair; never an empty piece', () => {
  assert.deepEqual(splitReplay(0, 'abcdef', 0), [{ text: 'abcdef', quiet: false }]);
  assert.deepEqual(splitReplay(0, 'abcdef', 6), [{ text: 'abcdef', quiet: true }]);
  assert.deepEqual(splitReplay(0, 'abcdef', 99), [{ text: 'abcdef', quiet: true }]);
  assert.deepEqual(splitReplay(10, 'abcdef', 13), [{ text: 'abc', quiet: true }, { text: 'def', quiet: false }]);
  assert.deepEqual(splitReplay(10, 'abcdef', 5), [{ text: 'abcdef', quiet: false }]);
  assert.deepEqual(splitReplay(0, '', 3), []);
  const p = splitReplay(0, 'a😀b', 2); // the boundary falls between the two halves of the emoji
  assert.deepEqual(p, [{ text: 'a😀', quiet: true }, { text: 'b', quiet: false }]);
  assert.deepEqual(splitReplay(0, 'ab😀', 3).map((x) => x.text).join(''), 'ab😀');
});

test('regression: a program asked DA and CPR once; a terminal that shows it LIVE answers once, one that REPLAYS it (panel reloaded) answers nothing', async () => {
  const stream = `${E}[?1049h${E}[H${E}[2J${DA}${CPR}screen drawn`;
  // live: the panel was there from the start (nothing served yet)
  const a = rig();
  a.feed.apply(ans({ gen: 1, seen: 0, from: 0, next: stream.length, total: stream.length, data: stream }));
  await a.settle();
  assert.equal(a.sent.length, 2, 'live: the two queries are answered (the program needs them)');
  assert.match(a.sent[0], /^\x1b\[\?1;2c$/);
  assert.match(a.sent[1], /^\x1b\[\d+;\d+R$/);
  // reload: a fresh terminal asks from 0 while everything up to `total` was already served
  const b = rig();
  b.feed.apply(ans({ gen: 1, seen: stream.length, from: 0, next: stream.length, total: stream.length, data: stream }));
  await b.settle();
  assert.equal(b.sent.length, 0, 'replay: nothing goes back to the program');
  assert.equal(b.naive.length, 2, 'the terminal DID answer: only the gate kept it from the program (this is what used to reach vim as typed keys)');
  // the control: without the gate the same replay sends both
  const c = rig({ noGate: true });
  c.feed.apply(ans({ gen: 1, seen: stream.length, from: 0, next: stream.length, total: stream.length, data: stream }));
  await c.settle();
  assert.equal(c.sent.length, 2, 'without the gate: 2 stray answers (before the fix)');
  // after the replay, a NEW query from the live program is answered, once
  const more = `${CPR}`;
  b.feed.apply(ans({ gen: 1, seen: stream.length, from: stream.length, next: stream.length + more.length, total: stream.length + more.length, data: more }));
  await b.settle();
  assert.equal(b.sent.length, 1);
  assert.match(b.sent[0], /R$/);
});

test('a paged replay is quiet on EVERY page, and the boundary falls in the middle of a page', async () => {
  const old = `${E}[?1049h${DA}${CPR}${E}[?1004h${E}[?2026$p`.padEnd(3000, '.'); // 3000 characters already served, with four queries
  const live = `${CPR}new`;
  const r = rig();
  let off = 0;
  for (let i = 0; i < 3; i++) off = r.feed.apply(ans({ gen: 7, seen: 3000, from: i * 1000, next: (i + 1) * 1000, total: 3000 + live.length, data: old.slice(i * 1000, (i + 1) * 1000), more: true }));
  assert.equal(off, 3000);
  await r.settle();
  assert.equal(r.sent.length, 0, 'three pages of replay: no answer');
  r.feed.apply(ans({ gen: 7, seen: 3000, from: 3000, next: 3000 + live.length, total: 3000 + live.length, data: live }));
  await r.settle();
  assert.equal(r.sent.length, 1, 'the live query after it is answered');
  // a page that straddles the boundary: 2 replayed queries, then 1 live
  const s = rig();
  const text = `${DA}${CPR}`.padEnd(100, ' ') + CPR;
  s.feed.apply(ans({ gen: 2, seen: 100, from: 0, next: text.length, total: text.length, data: text }));
  await s.settle();
  assert.equal(s.sent.length, 1, 'only the query after the boundary');
});

test('reset (the part the terminal wanted was dropped): the whole answer is a replay; the terminal starts over inside the alternate screen', async () => {
  const r = rig();
  const first = `${E}[?1049h${CPR}one`;
  r.feed.apply(ans({ gen: 3, seen: 0, from: 0, next: first.length, total: first.length, data: first }));
  await r.settle();
  assert.equal(r.sent.length, 1);
  const kept = `${E}[H${CPR}${DA}two`; // what the service still has, starting after the cut
  r.feed.apply(ans({ gen: 3, seen: first.length, from: 5000, next: 5000 + kept.length, total: 5000 + kept.length, data: kept, reset: true }));
  await r.settle();
  assert.equal(r.sent.length, 1, 'no new answer for the replayed part');
  const line = (y) => r.term.buffer.active.getLine(y)?.translateToString(true);
  assert.equal(r.term.buffer.active.type, 'alternate', 'it is in the alternate screen (ENTER_ALT was written first)');
  assert.match(line(0), /two/);
});

test('a NEW generation (the program left the alternate screen and came back between two reads): the terminal starts over and the new screen arrives, answered once', async () => {
  const r = rig();
  const one = `${E}[?1049h${E}[Hfirst screen ${'x'.repeat(30_000)}`; // the reader holds a big offset
  let off = r.feed.apply(ans({ gen: 1, seen: 0, from: 0, next: one.length, total: one.length, data: one }));
  assert.equal(off, one.length);
  // the service: a brand new buffer (gen 2) with 36 characters; the reader asks from=30030 with gen 1
  const a = startAlt(2);
  a.buf.append(`${E}[?1049h${CPR}vim here`);
  const got = readAlt(a, off, r.feed.gen());
  assert.deepEqual([got.reset, got.from, got.gen, got.seen], [true, 0, 2, 0], 'the old offset means nothing in the new entry: start over');
  assert.ok(got.data.includes('vim here'), 'the second screen does arrive');
  off = r.feed.apply({ ...got, active: true });
  await r.settle();
  assert.equal(off, got.next);
  assert.equal(r.feed.gen(), 2);
  assert.equal(r.sent.length, 1, 'the new program\'s query is live (nothing served yet): answered once');
  assert.match(r.term.buffer.active.getLine(0).translateToString(true), /vim here/);
  assert.ok(!r.term.buffer.active.getLine(0).translateToString(true).includes('first screen'));
});

test('readAlt (service side): gen, seen, reset when the reader is ahead (from > total) or holds another entry, offsets of a normal reader untouched', () => {
  const a = startAlt(5);
  a.buf.append('hello world');
  const first = readAlt(a, 0, null);
  assert.deepEqual([first.gen, first.seen, first.from, first.next, first.reset, first.data], [5, 0, 0, 11, false, 'hello world']);
  const again = readAlt(a, 0, 5);
  assert.deepEqual([again.seen, again.reset, again.data], [11, false, 'hello world'], 'a second reader (a reload) sees that everything was served');
  a.buf.append('!');
  const live = readAlt(a, 11, 5);
  assert.deepEqual([live.data, live.seen, live.reset], ['!', 11, false]);
  assert.equal(readAlt(a, 12, 5).seen, 12);
  const ahead = readAlt(a, 99999, 5);
  assert.deepEqual([ahead.reset, ahead.from, ahead.data], [true, 0, 'hello world!'], 'from > total: start over');
  const other = readAlt(a, 3, 4);
  assert.deepEqual([other.reset, other.from, other.gen], [true, 0, 5], 'another entry: start over');
  assert.equal(readAlt(a, 3, null).reset, false, 'a reader that does not know an entry yet is just served');
  const none = startAlt(9);
  assert.deepEqual([readAlt(none, 0, null).data, readAlt(none, 5, 9).reset], ['', true], 'an empty entry: nothing, and an offset past it is a reset');
});

test('altterm.ts uses the feed: the terminal\'s answers are gated, every pull carries the generation, and no onBinary goes to the program (static check)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/panel/altterm.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('feed.accepting()') && src.includes('createFeed(term,') && src.includes('feed.apply(') && src.includes('feed.gen()'));
  assert.ok(!src.includes('onBinary'), 'binary answers are not forwarded');
  const main = readFileSync(new URL('../src/panel/main.ts', import.meta.url), 'utf8');
  assert.ok(main.includes('&gen=${gen}'), 'the panel sends the generation it knows');
});

// ---- keys are not answers ---------------------------------------------------------------------------------------------------------------

const QUERIES = [`${E}[c`, `${E}[0c`, `${E}[>c`, `${E}[>0c`, `${E}[=c`, `${E}[5n`, `${E}[6n`, `${E}[?6n`, `${E}[?996n`, `${E}[?2004$p`, `${E}[?1049$p`, `${E}[4$p`, `${E}[18t`, `${E}[14t`, `${E}[16t`,
  `${E}[>0q`, `${E}P$qm${E}\\`, `${E}P+q544e${E}\\`, `${E}]10;?${E}\\`, `${E}]11;?\x07`, `${E}]4;1;?\x07`, `${E}[?1004h`];

test('isAutoReply: everything xterm.js answers on its own (DA, DA2, DSR, CPR, DECRQM, window reports, XTVERSION, DCS/OSC replies, focus) is recognised…', async () => {
  const r = rig();
  r.term.write(`${E}[?1004h`);
  await r.settle();
  for (const q of QUERIES) r.term.write(q);
  r.term.write(`${E}[I${E}[O`); // (focus events are sent by xterm when the focus changes: simulated below)
  await r.settle();
  assert.ok(r.naive.length >= 6, `xterm answered ${r.naive.length} of them`);
  for (const d of r.naive) assert.equal(isAutoReply(d), true, `an automatic answer: ${JSON.stringify(d)}`);
  for (const d of [`${E}[I`, `${E}[O`, `${E}[?1;2c`, `${E}[>0;276;0c`, `${E}[24;80R`, `${E}[?24;80R`, `${E}[0n`, `${E}[?2004;1$y`, `${E}[8;24;80t`, `${E}P>|xterm.js(6.0.0)${E}\\`, `${E}]10;rgb:ffff/ffff/ffff${E}\\`, `${E}]11;rgb:0000/0000/0000\x07`]) assert.equal(isAutoReply(d), true, JSON.stringify(d));
});

test('isAutoReply: …and nothing a person types is: letters, Enter, Esc, Ctrl keys, arrows, F-keys, Home/End, Delete, paste, IME text, mouse reports', () => {
  for (const d of ['a', 'x', ':wq\r', '\r', '\x1b', '\x03', '\x04', '\t', '\x7f', '日本語', '😀', 'c', 'R', 'n', 't',
    `${E}[A`, `${E}[B`, `${E}[C`, `${E}[D`, `${E}[H`, `${E}[F`, `${E}[3~`, `${E}[5~`, `${E}[6~`, `${E}OP`, `${E}OQ`, `${E}[15~`, `${E}[1;5C`, `${E}[1;2A`, `${E}[Z`, `${E}b`, `${E}f`, `${E}x`,
    `${E}[200~hello c${E}[201~`, `${E}[<0;10;5M`, `${E}[<0;10;5m`, `${E}[M !!`, `${E}[2004;1$`, 'hello\n', `${E}[u`, `${E}[27;5;9~`, `${E}[97;5u`]) assert.equal(isAutoReply(d), false, JSON.stringify(d));
});

test('during a replay a typed key still goes and an automatic answer does not', async () => {
  const r = rig();
  const stream = `${E}[?1049h${DA}${CPR}`.padEnd(2000, '.');
  r.feed.apply(ans({ gen: 1, seen: 2000, from: 0, next: 2000, total: 2000, data: stream }));
  // before the writes finish: a key (what xterm would emit for the user's "x")
  assert.equal(r.feed.accepting(), false, 'a replay is being written');
  const keyAllowed = r.feed.accepting() || !isAutoReply('x');
  assert.equal(keyAllowed, true);
  await r.settle();
  assert.deepEqual(r.sent, [], 'no automatic answer reached the program');
  assert.equal(r.naive.length, 2);
});

test('onNewScreen: the terminal is told on the first answer, on a new generation and on a reset, not on an ordinary continuation', async () => {
  const r = rig();
  r.feed.apply(ans({ gen: 1, seen: 0, from: 0, next: 5, total: 5, data: 'hello' }));
  r.feed.apply(ans({ gen: 1, seen: 5, from: 5, next: 8, total: 8, data: 'abc' }));
  assert.equal(r.screens.length, 1, 'first answer only');
  r.feed.apply(ans({ gen: 2, seen: 0, from: 0, next: 3, total: 3, data: 'new' }));
  assert.equal(r.screens.length, 2, 'a new generation (the program left and came back)');
  r.feed.apply(ans({ gen: 2, seen: 3, from: 900, next: 903, total: 903, data: 'cut', reset: true }));
  assert.equal(r.screens.length, 3, 'a reset');
  r.feed.apply(ans({ gen: 2, seen: 903, from: 903, next: 904, total: 904, data: '!' }));
  assert.equal(r.screens.length, 3);
  await r.settle();
});

test('altterm.ts: the size is sent again on a new screen (forced, even if it did not change), only once fitted; the service keeps the last size of the command (static check)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/panel/altterm.ts', import.meta.url), 'utf8');
  assert.ok(/createFeed\(term, \(\) => \{ if \(lastCols > 0\) d\.resize\(term\.cols, term\.rows\); \}\)/.test(src));
  assert.ok(src.includes('!feed.accepting() && isAutoReply(s)'));
  const svc = readFileSync(new URL('../src/service/main.ts', import.meta.url), 'utf8');
  assert.ok(svc.includes('altSize') && svc.includes('if (s.altSize) { s.size = { ...s.altSize }; sendSize(s); }') && svc.includes('endAlt(s, true)'));
});
