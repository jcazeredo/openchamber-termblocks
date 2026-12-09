import assert from 'node:assert/strict';
import { test } from 'node:test';

import { altSwitch, createRawBuffer, cutPoint, ENTER_ALT, pieces, RAW_CAP } from '../src/core/altscreen.ts';
import { serializeSession, parseSession } from '../src/core/persist.ts';
import { createStreamParser } from '../src/service/stream.ts';

const E = '\x1b';
const harness = () => {
  const ev = [];
  const feed = createStreamParser({
    output: (t) => ev.push(['out', t]), raw: (t) => ev.push(['raw', t]), fullscreen: (on) => ev.push([on ? 'enter' : 'leave']),
    cmdStart: () => ev.push(['C']), cmdEnd: (c, cwd) => ev.push(['D', c, cwd]), snapshot: (b) => ev.push(['X', b]),
  });
  // adjacent events of the same kind are merged: how a stream is cut into chunks must not matter
  const merged = () => { const m = []; for (const e of ev) { const l = m[m.length - 1]; if (l && l[0] === e[0] && (e[0] === 'out' || e[0] === 'raw')) l[1] += e[1]; else m.push([...e]); } return m; };
  return { feed, ev, merged };
};

test('altSwitch: 1049, 1047 and 47, h and l, with other parameters in the same sequence', () => {
  for (const n of ['1049', '1047', '47']) { assert.equal(altSwitch(`${E}[?${n}h`), 'enter', n); assert.equal(altSwitch(`${E}[?${n}l`), 'leave', n); }
  assert.equal(altSwitch(`${E}[?25;1049h`), 'enter');
  assert.equal(altSwitch(`${E}[?1049;25l`), 'leave');
  assert.equal(altSwitch(`${E}[?1;47;2004h`), 'enter');
  assert.equal(altSwitch(`${E}[?25l${''}`), null, '?25l alone is not an alternate-screen switch');
  assert.equal(altSwitch(`${E}[?47;1049h`), 'enter', 'two switch parameters are one switch');
  assert.equal(altSwitch(`${E}[?;1049h`), 'enter', 'an empty parameter is skipped');
  for (const bad of [`${E}[?1048h`, `${E}[?1049`, `${E}[1049h`, `${E}[?1049$p`, `${E}[?1049;h`.replace('1049;', 'x'), `${E}[?104h`, `${E}[?10490h`, `${E}[?1049000h`, `${E}[?h`, `${E}[?l`, `${E}[?1049 h`, `${E}[>1049h`, '', 'x', `${E}[?1049hh`]) assert.equal(altSwitch(bad), null, JSON.stringify(bad));
});

test('stream: enter / leave in one chunk: text before is output, the screen is raw, text after is output; the sequences themselves are raw only', () => {
  const h = harness();
  h.feed(`before\r\n${E}[?1049h${E}[H${E}[2Jhello vim${E}[?1049lafter\r\n`);
  assert.deepEqual(h.merged(), [['out', 'before\r\n'], ['enter'], ['raw', `${E}[?1049h${E}[H${E}[2Jhello vim${E}[?1049l`], ['leave'], ['out', 'after\r\n']]);
});

test('stream: split at EVERY position (all chunk sizes): the same events, nothing lost or doubled', () => {
  const text = `pre ${E}[1;31mred${E}[0m\r\n${E}[?25;1049h${E}[Hscreen ${E}[38;5;12mblue${E}[0m${E}]0;title\x07 more${E}[?25;1049l post\r\n`;
  const one = harness(); one.feed(text);
  const want = JSON.stringify(one.merged());
  for (let i = 1; i < text.length; i++) { const h = harness(); h.feed(text.slice(0, i)); h.feed(text.slice(i)); assert.equal(JSON.stringify(h.merged()), want, `split at ${i}`); }
  const h = harness(); for (const c of text) h.feed(c); // one character at a time
  assert.equal(JSON.stringify(h.merged()), want);
  const kinds = one.merged().map((e) => e[0]);
  assert.deepEqual(kinds, ['out', 'enter', 'raw', 'leave', 'out']);
  assert.ok(!one.merged()[2][1].includes('title'), 'OSC (the title) is not in the raw stream');
});

test('stream: ESC[?25;1049h and variants 1047 / 47 enter; a leave without an enter is dropped; entering twice is one entry', () => {
  for (const seq of [`${E}[?1047h`, `${E}[?47h`, `${E}[?25;1049h`, `${E}[?1049;2004h`]) {
    const h = harness(); h.feed(`a${seq}b${E}[?1049lc`);
    assert.deepEqual(h.merged().map((e) => e[0]), ['out', 'enter', 'raw', 'leave', 'out'], seq);
  }
  const h = harness(); h.feed(`x${E}[?1049ly`);
  assert.deepEqual(h.merged(), [['out', 'xy']], 'a leave when not in the alternate screen is dropped, as before');
  const g = harness(); g.feed(`${E}[?1049hA${E}[?1049hB${E}[?1049l`);
  assert.deepEqual(g.merged().map((e) => e[0]), ['enter', 'raw', 'leave']);
  assert.equal(g.ev.filter((e) => e[0] === 'enter').length, 1);
});

test('stream: inside the alternate screen only the END marker counts: C and X are ignored, other OSCs dropped, D leaves and ends', () => {
  const h = harness();
  h.feed(`${E}[?1049hA${E}]133;C\x07B${E}]133;X;QUJD\x07C${E}]52;c;aGk=\x07D${E}]8;;http://x\x07E`);
  assert.deepEqual(h.merged(), [['enter'], ['raw', `${E}[?1049hABCDE`]], 'no cmdStart, no snapshot, no clipboard, no link');
  h.feed(`${E}]133;D;3;/tmp/x\x07`);
  assert.deepEqual(h.merged().slice(-2), [['leave'], ['D', 3, '/tmp/x']], 'D takes it back to normal even though the program never left');
  h.feed('after');
  assert.deepEqual(h.merged().at(-1), ['out', 'after']);
  h.feed(`${E}]133;C\x07run`);
  assert.deepEqual(h.merged().slice(-2), [['C'], ['out', 'run']], 'outside it, C works again');
});

test('stream: a program that dies in the alternate screen (no leave) and a shell that prints a prompt: D recovers every time, also split in pieces', () => {
  const text = `${E}[?1049hscreen${E}]133;D;137;/home/u\x07prompt$ `;
  for (let i = 1; i < text.length; i++) {
    const h = harness(); h.feed(text.slice(0, i)); h.feed(text.slice(i));
    assert.deepEqual(h.merged().map((e) => e[0]), ['enter', 'raw', 'leave', 'D', 'out'], `split at ${i}`);
    assert.deepEqual(h.merged().at(-1), ['out', 'prompt$ ']);
  }
});

test('stream: hostile input in the alternate screen: 2 MB of unfinished escapes and OSCs does not stall or grow what is held', () => {
  const h = harness();
  const t0 = Date.now();
  h.feed(`${E}[?1049h`);
  for (let i = 0; i < 200; i++) h.feed(`${E}[`.repeat(5000) + `${E}]0;` + 'x'.repeat(5000) + '\n');
  h.feed(`${E}[?1049l`);
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
  assert.equal(h.merged().at(-1)[0], 'leave');
});

test('stream: the normal path is unchanged: no raw events without the alternate screen, output exactly as before', () => {
  const h = harness();
  h.feed(`${E}[31mred${E}[0m\r\nplain ${E}[?25l${E}[?25h ok`);
  assert.deepEqual(h.ev.filter((e) => e[0] === 'raw' || e[0] === 'enter'), []);
  assert.equal(h.merged().map((e) => e[1]).join(''), `${E}[31mred${E}[0m\r\nplain ${E}[?25l${E}[?25h ok`);
});

// ---- the bounded raw buffer ------------------------------------------------------------------------------------------------------------

test('raw buffer: append / read with absolute offsets, paging, nothing new = empty', () => {
  const b = createRawBuffer(1000);
  b.append('hello '); b.append('world');
  assert.deepEqual(b.read(0), { from: 0, data: 'hello world', next: 11, total: 11, reset: false, more: false });
  assert.deepEqual(b.read(6), { from: 6, data: 'world', next: 11, total: 11, reset: false, more: false });
  assert.deepEqual(b.read(11), { from: 11, data: '', next: 11, total: 11, reset: false, more: false });
  assert.deepEqual(b.read(5, 3), { from: 5, data: ' wo', next: 8, total: 11, reset: false, more: true });
  assert.equal(b.read(99).data, '', 'asking past the end is nothing');
  assert.equal(b.read(-5).from, 0);
  assert.equal(b.read(NaN).from, 0);
  b.append('');
  assert.equal(b.total(), 11);
});

test('raw buffer: it never grows past cap + a quarter; the oldest goes; offsets stay absolute; a reader behind the cut is told to start over', () => {
  const b = createRawBuffer(1000);
  for (let i = 0; i < 100; i++) b.append(`line ${String(i).padStart(3, '0')}\n`.repeat(20)); // 100 x 180 characters
  assert.equal(b.total(), 100 * 180);
  assert.ok(b.length() <= 1250, `kept ${b.length()}`);
  assert.equal(b.start() + b.length(), b.total());
  const r = b.read(0);
  assert.equal(r.reset, true);
  assert.equal(r.from, b.start());
  assert.equal(r.next, b.total());
  assert.ok(r.data.endsWith('line 099\n'));
  const ahead = b.read(b.total() - 9);
  assert.deepEqual([ahead.reset, ahead.data], [false, 'line 099\n'.slice(0, 9)]);
  const huge = createRawBuffer(); for (let i = 0; i < 200; i++) huge.append('x'.repeat(1_000_000)); // 200 MB through it
  assert.ok(huge.length() <= RAW_CAP * 1.25 + 1, `kept ${huge.length()}`);
  assert.equal(huge.total(), 200_000_000);
});

test('raw buffer: a cut starts at a clear / cursor-home when there is one close by, else at an escape, never inside a surrogate pair', () => {
  const frame = (n) => `${E}[H${E}[2Jframe ${n} ${'.'.repeat(90)}\n`;
  let text = ''; for (let i = 0; i < 30; i++) text += frame(i);
  const at = cutPoint(text, 1500);
  assert.ok(text.slice(at).startsWith(`${E}[H`), 'starts at a cursor-home');
  assert.ok(text.length - at <= 1500 && text.length - at > 1500 - 150, 'keeps about the requested amount (a little less: the cut moves forward to the next screen draw)');
  assert.equal(cutPoint('short', 1000), 0);
  const noReset = 'a'.repeat(5000) + `${E}[31mred` + 'b'.repeat(5000);
  assert.equal(noReset.slice(cutPoint(noReset, 6000)).startsWith(`${E}[31m`) || cutPoint(noReset, 6000) === 4000, true);
  const pair = 'x'.repeat(100) + '😀'.repeat(100);
  const c = cutPoint(pair, 101); // 100 'x' + 200 units of emoji: the natural cut at 99... never between the halves
  const code = pair.charCodeAt(c);
  assert.ok(!(code >= 0xdc00 && code <= 0xdfff), 'not on a low surrogate');
  const b = createRawBuffer(100);
  b.append('😀'.repeat(40)); // 80 units
  const r = b.read(0, 41); // a page boundary inside a pair
  assert.ok(!(r.data.charCodeAt(r.data.length - 1) >= 0xd800 && r.data.charCodeAt(r.data.length - 1) <= 0xdbff), 'a page does not end on a high surrogate');
  assert.equal(r.next, r.from + r.data.length);
});

test('raw buffer: a typical session is kept whole (a vim session is a few KB), and ENTER_ALT is the enter sequence', () => {
  const b = createRawBuffer();
  b.append(`${E}[?1049h${E}[Hhello`); b.append(' vim');
  const r = b.read(0);
  assert.deepEqual([r.reset, r.data.startsWith(ENTER_ALT), r.more], [false, true, false]);
  assert.equal(ENTER_ALT, `${E}[?1049h`);
});

test('pieces: typed or pasted text goes to /input in order, in pieces that never split a surrogate pair', () => {
  assert.deepEqual(pieces(''), []);
  assert.deepEqual(pieces('abc', 2), ['ab', 'c']);
  const big = 'x'.repeat(100_000) + '😀' + 'y'.repeat(10);
  const p = pieces(big);
  assert.equal(p.join(''), big);
  assert.ok(p.every((x) => x.length <= 16_384 && x.length > 0));
  for (const x of pieces('😀'.repeat(50), 5)) { const c = x.charCodeAt(x.length - 1); assert.ok(!(c >= 0xd800 && c <= 0xdbff), JSON.stringify(x)); assert.equal(x.charCodeAt(0) >= 0xdc00 && x.charCodeAt(0) <= 0xdfff, false); }
});

test('persist: the full-screen state is runtime only: `alt` is never saved, `fullscreen` (it used the screen) is, and a restored block is not in the alternate screen', () => {
  const blk = { id: 1, cmd: 'vim', cwd: '/tmp', state: 'done', exit: 0, startedAt: 1, endedAt: 2, out: 'x', truncated: false, fullscreen: true, alt: true };
  const text = serializeSession({ id: 's1', shellName: 'zsh', cwd: '/tmp', nextId: 2, ran: true, blocks: [blk] }, 1, 5);
  assert.ok(!/"alt"/.test(text));
  const back = parseSession(text);
  assert.equal(back.blocks[0].fullscreen, true);
  assert.equal('alt' in back.blocks[0], false);
});
