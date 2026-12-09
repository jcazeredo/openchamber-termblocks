import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AnsiView } from '../src/core/ansi.ts';
import { buildMarkdown, MARKDOWN_CMD_MAX } from '../src/core/markdown.ts';

// Reads the fenced block back the way a Markdown renderer does (CommonMark): the opening fence, its info string, the content up to the first
// closing fence that is at least as long, and whatever follows.
const readFence = (md) => {
  const lines = md.split('\n');
  const open = /^(`{3,})(\S*)$/.exec(lines[0]);
  assert.ok(open, `not a fence: ${JSON.stringify(lines[0])}`);
  const [, ticks, info] = open;
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (new RegExp(`^\`{${ticks.length},}\\s*$`).test(lines[i])) { end = i; break; }
  assert.ok(end !== -1, 'the block is never closed');
  return { ticks: ticks.length, info, body: lines.slice(1, end), after: lines.slice(end + 1) };
};

test('markdown: a ```sh block with "$ command" and the output, nothing after it', () => {
  const r = buildMarkdown({ cmd: 'ls -la /tmp', output: 'total 0\nfile one\n' });
  assert.equal(r.text, '```sh\n$ ls -la /tmp\ntotal 0\nfile one\n```');
  assert.deepEqual([r.omittedLines, r.cutLine, r.totalLines, r.cmdCut], [0, false, 2, false]);
  const f = readFence(r.text);
  assert.deepEqual([f.ticks, f.info, f.body, f.after], [3, 'sh', ['$ ls -la /tmp', 'total 0', 'file one'], []]);
});

test('markdown: no output, a multi-line command, CRLF, trailing blanks', () => {
  assert.equal(buildMarkdown({ cmd: 'true', output: '' }).text, '```sh\n$ true\n```');
  assert.equal(buildMarkdown({ cmd: 'echo a\r\necho b\r\n\n', output: 'a\nb\n\n\n' }).text, '```sh\n$ echo a\necho b\na\nb\n```');
  assert.equal(buildMarkdown({ cmd: '  ls  ', output: 'x   \n  y  ' }).text, '```sh\n$   ls\nx\n  y\n```', 'the command keeps its leading blanks, loses trailing ones; each output line loses trailing blanks');
});

test('markdown: no ANSI in it, \\r progress resolved, a cut escape at the end removed', () => {
  const r = buildMarkdown({ cmd: 'build', output: '\x1b[31mred\x1b[0m \x1b]8;;http://x\x07link\x1b]8;;\x07\nprogress 10%\rprogress 100%\ndone\x1b[3' });
  assert.equal(r.text, '```sh\n$ build\nred link\nprogress 100%\ndone\n```');
  assert.ok(!/\x1b/.test(r.text));
});

test('markdown: the fence is longer than any run of backticks inside, in the command or the output, and the content is NOT changed', () => {
  for (const run of [1, 2, 3, 4, 7, 8, 20, 100]) {
    const ticks = '`'.repeat(run);
    for (const [cmd, out] of [[`echo ${ticks}`, 'x'], ['x', `a ${ticks} b`], ['x', `${ticks}\n${ticks}sh\ncode\n${ticks}`], [`echo "${ticks}"`, `${ticks}`]]) {
      const r = buildMarkdown({ cmd, output: out });
      const f = readFence(r.text);
      assert.equal(f.ticks, Math.max(3, run + 1), `run ${run}`);
      assert.deepEqual(f.after, [], 'nothing after the closing fence: a ```-line inside could not close it early');
      assert.equal(f.body.join('\n'), `$ ${cmd}\n${out}`, 'exactly the text (no zero-width characters inserted)');
      assert.ok(!r.text.includes('​'));
    }
  }
  assert.equal(readFence(buildMarkdown({ cmd: 'x', output: '``\n```\n````' }).text).ticks, 5);
  assert.equal(buildMarkdown({ cmd: 'x', output: 'a`b' }).text.startsWith('```sh\n'), true, 'a single backtick keeps the minimum of three');
});

test('markdown: a huge output (> 2000 lines) is whole when there is no limit; folded or not makes no difference (it uses the stored text)', () => {
  const v = new AnsiView();
  let text = '';
  for (let i = 0; i < 5000; i++) text += `line ${i} https://a.test/${i} src/f.ts:${i}\n`;
  v.feed(text);
  const r = buildMarkdown({ cmd: 'big', output: v.text() });
  const f = readFence(r.text);
  assert.equal(f.body.length, 5001);
  assert.equal(f.body[1], 'line 0 https://a.test/0 src/f.ts:0');
  assert.equal(f.body[5000], 'line 4999 https://a.test/4999 src/f.ts:4999');
  assert.equal(r.omittedLines, 0);
  assert.ok(!r.text.includes('class='), 'links are only a rendering matter: the text has no markup');
});

test('markdown: with a size limit (the clipboard takes 32 000) the OLDEST lines go, the fence stays whole and says so', () => {
  const lines = Array.from({ length: 5000 }, (_, i) => `line number ${i}`);
  const r = buildMarkdown({ cmd: 'big', output: lines.join('\n'), maxChars: 32_000 });
  assert.ok(r.text.length <= 32_000, `${r.text.length}`);
  assert.ok(r.omittedLines > 0 && r.omittedLines < 5000);
  const f = readFence(r.text);
  assert.equal(f.body[0], '$ big');
  assert.match(f.body[1], new RegExp(`^… ${r.omittedLines} lines omitted`));
  assert.equal(f.body.at(-1), 'line number 4999', 'the end of the output is what stays');
  assert.equal(f.body.length, 2 + (5000 - r.omittedLines));
  assert.deepEqual(f.after, []);
  assert.equal(buildMarkdown({ cmd: 'x', output: 'a\nb\nc', maxChars: 1000 }).omittedLines, 0);
  assert.match(buildMarkdown({ cmd: 'x', output: `${'y'.repeat(2000)}\nlast`, maxChars: 1000 }).text, /… 1 line omitted/);
});

test('markdown: a single line bigger than the limit keeps its END; a huge command is cut; never above the limit, whatever the input', () => {
  const r = buildMarkdown({ cmd: 'x', output: `${'a'.repeat(5000)}END`, maxChars: 1000 });
  assert.ok(r.text.length <= 1000 && r.cutLine);
  assert.match(r.text, /…a+END\n```$/);
  readFence(r.text);
  const c = buildMarkdown({ cmd: 'c'.repeat(50_000), output: 'out' });
  assert.ok(c.cmdCut && c.text.includes('(command cut)') && c.text.length < MARKDOWN_CMD_MAX + 200);
  for (const max of [1000, 1500, 5000, 32_000]) {
    for (const [cmd, out] of [['x', 'a\n'.repeat(10_000)], ['c'.repeat(9000), 'b'.repeat(20_000)], ['x', '`'.repeat(50)], ['x', Array.from({ length: 300 }, () => 'z'.repeat(400)).join('\n')]]) {
      const m = buildMarkdown({ cmd, output: out, maxChars: max });
      assert.ok(m.text.length <= Math.max(max, 1000), `max ${max}: ${m.text.length}`);
      readFence(m.text);
    }
  }
});

test('markdown: lone surrogates become U+FFFD, emoji and accents are kept', () => {
  const r = buildMarkdown({ cmd: 'echo \ud83d', output: 'ok \ude00 é 日本 😀' });
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(r.text));
  assert.ok(r.text.includes('é 日本 😀') && r.text.includes('�'));
});

// ---- the clipboard limit holds whatever the content, backtick runs included -----------------------------------------------------------

import { MAX_RUN } from '../src/core/markdown.ts';
const LIMIT = 32_000;
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

// A minimal CommonMark reading of the whole text: it must be ONE fenced block, opened on the first line, closed by the LAST line, and no line in
// between may close it (a line of only backticks at least as long as the opening fence).
const assertOneBlock = (text, what) => {
  const lines = text.split('\n');
  const open = /^(`{3,})sh$/.exec(lines[0]);
  assert.ok(open, `${what}: no opening fence`);
  const n = open[1].length;
  assert.ok(n <= MAX_RUN + 1, `${what}: the fence is ${n} long`);
  const closes = (l) => new RegExp(`^\`{${n},}\\s*$`).test(l);
  assert.ok(closes(lines.at(-1)), `${what}: the last line does not close it`);
  for (let i = 1; i < lines.length - 1; i++) assert.ok(!closes(lines[i]), `${what}: line ${i} closes the block early`);
  assert.equal(lines.at(-1).length, n, `${what}: the closing fence has the opening's length`);
  return lines.slice(1, -1);
};

test('markdown: a line of backticks (200 000, 16 000, 5 000, 199, 198, 100) stays within 32 000 characters and in ONE closed block', () => {
  for (const run of [200_000, 16_000, 5_000, 199, 198, 100, 3]) {
    for (const where of ['output', 'command', 'both']) {
      const t = '`'.repeat(run);
      const r = buildMarkdown({ cmd: where === 'output' ? 'echo' : t, output: where === 'command' ? 'ok' : t, maxChars: LIMIT });
      assert.ok(r.text.length <= LIMIT, `${run} in ${where}: ${r.text.length}`);
      assertOneBlock(r.text, `${run} in ${where}`);
      assert.ok(!LONE.test(r.text));
    }
  }
  // what was said: runs up to MAX_RUN are untouched; a longer one gets a U+200B every 198, and nothing else changes
  const a = buildMarkdown({ cmd: 'x', output: '`'.repeat(198) });
  assert.equal(a.text.split('\n')[0], '`'.repeat(199) + 'sh');
  assert.ok(a.text.includes('`'.repeat(198)) && !a.text.includes('​'));
  const b = buildMarkdown({ cmd: 'x', output: '`'.repeat(500) });
  assert.equal(b.text.split('\n')[2], ['`'.repeat(198), '`'.repeat(198), '`'.repeat(104)].join('​'));
  assert.equal(b.text.split('\n')[2].replaceAll('​', ''), '`'.repeat(500), 'no backtick lost');
  assert.equal(b.text.split('\n')[0], '`'.repeat(199) + 'sh');
});

test('markdown: 100 000 lines, one line of 200 000 emoji, one of 2 MB: always <= 32 000, one closed block, the end of the output kept, no half emoji', () => {
  const many = Array.from({ length: 100_000 }, (_, i) => `line ${i}`).join('\n');
  const r1 = buildMarkdown({ cmd: 'big', output: many, maxChars: LIMIT });
  assert.ok(r1.text.length <= LIMIT);
  const body1 = assertOneBlock(r1.text, '100 000 lines');
  assert.equal(body1.at(-1), 'line 99999');
  assert.match(body1[1], new RegExp(`^… ${r1.omittedLines} lines omitted`));
  assert.equal(r1.omittedLines + (body1.length - 2), 100_000);

  const emoji = '😀'.repeat(200_000);
  const r2 = buildMarkdown({ cmd: 'e', output: emoji, maxChars: LIMIT });
  assert.ok(r2.text.length <= LIMIT, `${r2.text.length}`);
  assertOneBlock(r2.text, 'emoji');
  assert.ok(!LONE.test(r2.text) && r2.cutLine);
  assert.ok(r2.text.includes('😀'));

  for (const big of ['a'.repeat(2_000_000), 'é\n'.repeat(1_000_000), `${'`'.repeat(10)}${'x'.repeat(100)}\n`.repeat(50_000)]) {
    const r = buildMarkdown({ cmd: 'c'.repeat(30_000), output: big, maxChars: LIMIT });
    assert.ok(r.text.length <= LIMIT, `${r.text.length}`);
    assertOneBlock(r.text, 'huge');
  }
});

test('markdown: fuzz with hostile backticks, emoji, ZWSP and fence-like lines: <= limit, one closed block, never a lone surrogate', () => {
  let seed = 2024;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const atoms = ['`', '``', '```', '````', '`'.repeat(150), '`'.repeat(198), '`'.repeat(199), '`'.repeat(400), '`'.repeat(3000), '\n', '\n```\n', '\n````sh\n', ' ', 'x', '😀', '\ud83d', '\ude00', '​', 'é', '\r', '\x1b[31m', 'a'.repeat(500)];
  for (let n = 0; n < 1500; n++) {
    let out = '';
    let cmd = '';
    for (let i = 0, k = Math.floor(rnd() * 25); i < k; i++) out += atoms[Math.floor(rnd() * atoms.length)];
    for (let i = 0, k = Math.floor(rnd() * 6); i < k; i++) cmd += atoms[Math.floor(rnd() * atoms.length)];
    for (const max of [1000, 2500, LIMIT]) {
      const r = buildMarkdown({ cmd, output: out.repeat(1 + Math.floor(rnd() * 3)), maxChars: max });
      assert.ok(r.text.length <= max, `max ${max}: ${r.text.length} for ${JSON.stringify([cmd, out]).slice(0, 80)}`);
      assertOneBlock(r.text, `fuzz ${n}`);
      assert.ok(!LONE.test(r.text));
    }
  }
});

test('markdown: when it fits nothing is touched, the fence is as short as the content allows (the cut path only reserves room, it does not widen it)', () => {
  const r = buildMarkdown({ cmd: 'ls', output: 'a\nb', maxChars: LIMIT });
  assert.equal(r.text, '```sh\n$ ls\na\nb\n```');
  const cut = buildMarkdown({ cmd: 'ls', output: Array.from({ length: 6000 }, (_, i) => `row ${i}`).join('\n'), maxChars: LIMIT });
  assert.equal(cut.text.split('\n')[0], '```sh', 'a short fence even after a cut');
  assert.ok(cut.text.length > LIMIT - 1000 && cut.text.length <= LIMIT, 'and it still uses almost all the room');
});
