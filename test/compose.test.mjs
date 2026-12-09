import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { clip } from '../src/core/collapse.ts';
import { safeHead, safeTail, wellFormed } from '../src/core/text.ts';

import {
  breakTicks, buildChatMessage, canExplain, cleanOutput, CMD_MAX_CHARS, COMPOSE_MAX_CHARS, CWD_MAX_CHARS, EXPLAIN_PROMPT, fenceFor, INTERRUPTED_EXIT,
  MAX_LINES, MAX_TICK_RUN, ZWSP,
} from '../src/core/compose.ts';

const nums = (n, pad = '') => Array.from({ length: n }, (_, i) => `${pad}line ${i + 1}`).join('\n');
const build = (o) => buildChatMessage({ cmd: 'ls', output: '', exit: 0, ...o });

test('plain message: the command and the output in one code block, no prompt', () => {
  const r = build({ cmd: 'git status', output: 'On branch main\nnothing to commit\n' });
  assert.equal(r.text, '```sh\n$ git status\nOn branch main\nnothing to commit\n```');
  assert.deepEqual([r.omittedLines, r.cutLine, r.shownLines, r.totalLines], [0, false, 2, 2]);
  assert.ok(!r.text.includes('omitted'), 'no warning when nothing was cut');
});

test('ANSI is removed: colors, cursor moves, OSC links (BEL and ST), other control characters', () => {
  const raw = '\x1b[31mred\x1b[0m \x1b[1;32mgreen\x1b[0m\n\x1b]8;;http://x\x07link\x1b]8;;\x07 \x1b[2K\x1b[1Gdone\n\x1b]0;title\x1b\\ok\x07\x00\x01';
  assert.deepEqual(cleanOutput(raw), ['red green', 'link done', 'ok']);
  const text = build({ output: raw }).text;
  assert.ok(!/\x1b|\x07|\x00/.test(text));
});

test('progress bars made with \\r keep the last state of the line; CRLF is a plain newline', () => {
  assert.deepEqual(cleanOutput('10%\r50%\r100%\ndone'), ['100%', 'done']);
  assert.deepEqual(cleanOutput('a\r\nb\r\n'), ['a', 'b']);
  assert.deepEqual(cleanOutput('x  \n\n  \n'), ['x'], 'trailing whitespace and blank lines are dropped');
});

test('empty output: just the command line in the block', () => {
  assert.equal(build({ cmd: 'true', output: '' }).text, '```sh\n$ true\n```');
  assert.equal(build({ cmd: 'true', output: '\n\x1b[0m\n' }).text, '```sh\n$ true\n```');
  assert.equal(build({ cmd: 'true', output: '' }).totalLines, 0);
});

test('cut by lines: only the last 200 stay, the notice says how many were left out', () => {
  const r = build({ cmd: 'seq 500', output: nums(500) });
  const lines = r.text.split('\n');
  assert.equal(r.shownLines, MAX_LINES);
  assert.equal(r.omittedLines, 300);
  assert.equal(lines[2], '… 300 lines omitted');
  assert.equal(lines[3], 'line 301', 'the cut falls between lines, and the end is kept');
  assert.equal(lines[lines.length - 2], 'line 500');
});

test('exactly 200 lines is not a cut; 201 is, and a single omitted line is singular', () => {
  assert.equal(build({ output: nums(200) }).omittedLines, 0);
  const r = build({ output: nums(201) });
  assert.equal(r.omittedLines, 1);
  assert.match(r.text, /… 1 line omitted\n/);
});

test('cut by characters: whole lines from the end, and the message stays under the host limit', () => {
  const out = Array.from({ length: 150 }, (_, i) => `${String(i + 1).padStart(3, '0')} ${'x'.repeat(296)}`).join('\n'); // ~45 000 chars
  const r = build({ cmd: 'big', output: out });
  assert.ok(r.text.length <= COMPOSE_MAX_CHARS, `length ${r.text.length}`);
  assert.ok(r.text.length > COMPOSE_MAX_CHARS - 400, 'it fills the room it has');
  assert.ok(r.omittedLines > 90 && r.cutLine === false);
  const body = r.text.split('\n').slice(3, -1);
  assert.ok(body.every((l) => /^\d{3} x{296}$/.test(l)), 'no line was cut in the middle');
  assert.equal(body[body.length - 1], `150 ${'x'.repeat(296)}`, 'the end of the output is what survives');
  assert.equal(Number(body[0].slice(0, 3)), 150 - body.length + 1, 'contiguous');
});

test('one huge last line: its end is kept, and the notice says so', () => {
  const r = build({ cmd: 'cat blob', output: `short\n${'a'.repeat(30_000)}END` });
  assert.ok(r.text.length <= COMPOSE_MAX_CHARS);
  assert.equal(r.cutLine, true);
  assert.equal(r.shownLines, 1);
  assert.match(r.text, /… 1 line omitted; the start of the last line was cut\n…a+END\n```$/);
});

test('code fence: longer than any run of backticks in the command or the output', () => {
  assert.equal(fenceFor('no ticks'), '```');
  assert.equal(fenceFor('a `b` c'), '```');
  assert.equal(fenceFor('``` inside'), '````');
  assert.equal(fenceFor('x ````` y ``` z'), '``````');
  const r = build({ cmd: 'echo "```"', output: 'before\n```js\ncode\n```\nafter' });
  assert.ok(r.text.startsWith('````sh\n') && r.text.endsWith('\n````'));
  assert.equal(r.text.split('\n').filter((l) => l.startsWith('````')).length, 2, 'only our two fences are that long');
});

test('"Explain error": the ready-made prompt first, the block, then the exit code and the folder', () => {
  const r = build({ cmd: 'ls /nope', output: 'ls: /nope: No such file or directory', exit: 1, cwd: '~/code/x', explain: true });
  assert.equal(r.text, `${EXPLAIN_PROMPT}\n\n\`\`\`sh\n$ ls /nope\nls: /nope: No such file or directory\n\`\`\`\n\nExit code: 1 · folder: ~/code/x`);
  assert.equal(EXPLAIN_PROMPT, 'Explain this error and suggest a fix.');
  assert.ok(!build({ output: 'x' }).text.includes('Explain this error'), 'the plain message has no prompt');
  assert.ok(build({ exit: 2, explain: true, output: 'x' }).text.endsWith('Exit code: 2'), 'no folder given: just the code');
});

test('"Explain error" keeps the total under the limit even with a long output, long command and many backticks', () => {
  const nasty = Array.from({ length: 400 }, (_, i) => `${'`'.repeat((i % 7) + 1)} ${'y'.repeat(120)}`).join('\n');
  const r = build({ cmd: `echo ${'z'.repeat(5000)}`, output: nasty, exit: 3, cwd: '~/a/b/c', explain: true });
  assert.ok(r.text.length <= COMPOSE_MAX_CHARS, `length ${r.text.length}`);
  assert.ok(r.text.startsWith(EXPLAIN_PROMPT));
  assert.ok(r.text.endsWith('Exit code: 3 · folder: ~/a/b/c'));
  assert.match(r.text, /\(command cut\)/);
});

test('a very long command is cut with a note', () => {
  const r = build({ cmd: 'x'.repeat(CMD_MAX_CHARS + 500), output: 'ok' });
  assert.ok(r.text.includes(`$ ${'x'.repeat(CMD_MAX_CHARS)} …(command cut)`));
  assert.ok(r.text.length < 2_200);
});

test('multi-line commands keep their lines, the "$ " only opens the first', () => {
  assert.equal(build({ cmd: 'for i in 1 2; do\n  echo $i\ndone\n', output: '1\n2' }).text, '```sh\n$ for i in 1 2; do\n  echo $i\ndone\n1\n2\n```');
});

test('"Explain error" is only for a finished command that failed by itself', () => {
  assert.equal(canExplain({ state: 'done', exit: 1 }), true);
  assert.equal(canExplain({ state: 'done', exit: 127 }), true);
  assert.equal(canExplain({ state: 'done', exit: 0 }), false, 'success');
  assert.equal(canExplain({ state: 'running', exit: null }), false, 'still running');
  assert.equal(canExplain({ state: 'pending', exit: null }), false);
  assert.equal(canExplain({ state: 'done', exit: INTERRUPTED_EXIT }), false, 'Ctrl-C (130) is the user stopping it, not an error');
  assert.equal(canExplain({ state: 'done', exit: null }), false);
});

test('the panel never sends anything to the chat: no host.prompt, no startSession, no send flag', () => {
  // Code only: the comments explain the rule and mention the forbidden names on purpose.
  const src = readFileSync(new URL('../src/panel/main.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(/host\.compose\(/.test(src), 'it does use compose');
  assert.ok(!/host\.prompt|\.startSession|sessions\.send|\bsend\s*:\s*true/.test(src), 'and nothing that sends');
  assert.ok(/mode:\s*'append'/.test(src), 'it appends to what the owner already typed');
  assert.ok(!/mode:\s*'replace'/.test(src), 'it never replaces the owner\'s draft');
});

// ---- the invariant: 1..16 000 characters whatever the input, never relying on the host cutting it ------------------------

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** What must hold for ANY message (checked on fixed regression cases and on 2 000 random ones). */
const checkInvariant = (r, input, label = '') => {
  const t = r.text;
  assert.ok(t.length <= COMPOSE_MAX_CHARS, `${label}: ${t.length} characters`);
  assert.ok(t.trim().length >= 1 && t.trim().length <= COMPOSE_MAX_CHARS, `${label}: trim length`);
  assert.equal(t, t.trim(), `${label}: no whitespace at either end (the host would trim it)`);
  assert.ok(!LONE_SURROGATE.test(t), `${label}: a lone half of a surrogate pair (it would show as a replacement character)`);
  const open = /^(?:Explain this error and suggest a fix\.\n\n)?(`{3,8})sh\n/.exec(t);
  assert.ok(open, `${label}: starts with the prompt (explain) or the opening fence`);
  assert.equal(open[0].startsWith(EXPLAIN_PROMPT), !!input.explain, `${label}: prompt only when explaining`);
  const fence = open[1];
  const hasMeta = input.explain && input.exit !== null;
  let close;
  if (hasMeta) {
    close = t.indexOf(`\n${fence}\n\nExit code: ${Number.isFinite(input.exit) ? Math.trunc(input.exit) : 'unknown'}`);
    assert.ok(close > 0, `${label}: closing fence followed by the whole footer`);
    assert.ok(/^Exit code: (-?\d+|unknown)( · folder: [^\n]+)?$/.test(t.slice(close + fence.length + 3)), `${label}: footer is intact`);
  } else {
    assert.ok(t.endsWith(`\n${fence}`), `${label}: ends with the closing fence`);
    close = t.length - fence.length - 1;
  }
  const body = t.slice(open[0].length, close);
  assert.ok(!new RegExp(`\`{${fence.length},}`).test(body), `${label}: the fence (${fence.length}) never appears as a run inside the block`);
  assert.ok(body.startsWith('$ '), `${label}: the block opens with the command`);
};

test('regression: a line of 20 000 backticks', () => {
  const input = { cmd: 'cat ticks', output: '`'.repeat(20_000), exit: 0 };
  const r = build(input);
  checkInvariant(r, input, '20k ticks');
  assert.ok(r.text.length < 16_000 && r.text.includes(ZWSP), 'long runs were broken up');
  assert.ok(r.text.startsWith('````````sh\n'), 'the fence is capped at 8');
});

test('regression: 9 000 backticks in the middle of a long output', () => {
  const output = `${nums(150)}\n${'`'.repeat(9_000)}\n${nums(150, 'b ')}`;
  const input = { cmd: 'x', output, exit: 1, cwd: '~/x', explain: true };
  const r = build(input);
  checkInvariant(r, input, '9k ticks');
  assert.ok(r.text.includes('b line 150'), 'the end of the output survives');
});

test('regression: a folder of 30 000 characters is cut', () => {
  const input = { cmd: 'x', output: 'boom', exit: 2, cwd: `/${'d'.repeat(30_000)}`, explain: true };
  const r = build(input);
  checkInvariant(r, input, 'cwd 30k');
  assert.ok(r.text.length < 1_000);
  assert.ok(r.text.endsWith(`d`) && r.text.includes(`· folder: …`), 'the END of the path stays');
  assert.ok(r.text.split('\n').pop().length <= CWD_MAX_CHARS + 40);
});

test('regression: a command of 100 000 characters, with and without line breaks', () => {
  for (const cmd of ['y'.repeat(100_000), Array.from({ length: 5_000 }, (_, i) => `echo ${i}`).join('\n'), `${'`'.repeat(50_000)}`]) {
    for (const explain of [false, true]) {
      const input = { cmd, output: nums(300), exit: 3, cwd: '~/a', explain };
      const r = build(input);
      checkInvariant(r, input, `cmd ${cmd.length} explain=${explain}`);
      assert.match(r.text, /\(command cut\)/);
      assert.ok(r.text.includes('line 300'), 'the output still gets its room');
    }
  }
});

test('edge cases: empty output, only backticks, nothing but escapes, a lone newline', () => {
  for (const output of ['', '```', '`'.repeat(7), '`'.repeat(8), '`'.repeat(100), '\x1b[0m\n\x1b[2K', '\n', '   \n  ']) {
    for (const explain of [false, true]) {
      const input = { cmd: output.includes('`') ? '```' : 'true', output, exit: explain ? 1 : 0, explain, cwd: '~' };
      checkInvariant(build(input), input, JSON.stringify(output));
    }
  }
});

test('breakTicks: runs of up to 7 are untouched, longer ones are split every 7 with a zero-width space', () => {
  assert.equal(breakTicks('a `b` ```c``` `````````'), `a \`b\` \`\`\`c\`\`\` ${'`'.repeat(7)}${ZWSP}${'``'}`);
  assert.equal(breakTicks('`'.repeat(MAX_TICK_RUN)), '`'.repeat(MAX_TICK_RUN));
  const long = breakTicks('`'.repeat(20_000));
  assert.ok(!/`{8,}/.test(long));
  assert.equal(long.replaceAll(ZWSP, '').length, 20_000, 'nothing but the zero-width spaces was added');
});

test('a sequence cut off at the end of the output leaves no stray "[3" or "8;;http"', () => {
  assert.deepEqual(cleanOutput('ok\x1b[3'), ['ok']);
  assert.deepEqual(cleanOutput('ok\x1b[38;5;'), ['ok']);
  assert.deepEqual(cleanOutput('ok\x1b]8;;http://example.com/a'), ['ok']);
  assert.deepEqual(cleanOutput('ok\x1b]8;;http://example.com/a\x1b'), ['ok'], 'an unfinished string terminator as well');
  assert.deepEqual(cleanOutput('ok\x1b'), ['ok']);
  assert.deepEqual(cleanOutput('ok\x1b('), ['ok']);
  assert.deepEqual(cleanOutput('a\x1b[31mred\x1b[0m'), ['ared'], 'complete sequences are cleaned as before');
  assert.deepEqual(cleanOutput('ab\b\bcd'), ['abcd'], 'backspace is only removed, not applied (documented)');
});

// A small seeded PRNG (mulberry32): the same 2 000 inputs on every run.
const prng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('fuzz: 2 000 varied inputs always give 1..16 000 characters with matching fences', () => {
  const rnd = prng(20261208);
  const int = (n) => Math.floor(rnd() * n);
  const pick = (arr) => arr[int(arr.length)];
  const piece = () => {
    switch (int(12)) {
      case 0: return '`'.repeat(1 + int(rnd() < 0.2 ? 25_000 : 12));
      case 1: return 'x'.repeat(1 + int(rnd() < 0.1 ? 30_000 : 200));
      case 2: return '\n'.repeat(1 + int(4));
      case 3: return pick(['\x1b[31m', '\x1b[0m', '\x1b[2K', '\x1b]8;;http://a.b\x07', '\x1b]0;t\x1b\\', '\x1b[', '\x1b', '\x1b]8;;http']);
      case 4: return `${pick(['10%', '50%', '100%'])}\r`;
      case 5: return pick(['ç', 'é', '日本語', '🙂', '​', '\t', '\b', '\x00', '\x07', '👨‍👩‍👧‍👦', '🇧🇷', '\u{1F9D1}', '\uD83D', '\uDE42']);
      case 6: return `line ${int(1000)}`;
      case 7: return '```';
      case 8: return '$ ';
      case 9: return 'Exit code: 9';
      case 10: return pick([' ', '  ', '\r\n', '🙂'.repeat(1 + int(rnd() < 0.2 ? 12_000 : 30))]);
      default: return Array.from({ length: 1 + int(400) }, (_, i) => `row ${i}`).join('\n');
    }
  };
  const text = (maxPieces) => Array.from({ length: int(maxPieces) }, piece).join('');
  for (let i = 0; i < 2_000; i++) {
    const input = {
      cmd: rnd() < 0.05 ? '' : text(6) || 'cmd',
      output: text(12),
      exit: pick([0, 1, 2, 127, 130, 137, 255, null, -1, NaN]),
      cwd: rnd() < 0.2 ? undefined : text(3).replace(/\n/g, ''),
      explain: rnd() < 0.5,
    };
    const r = buildChatMessage(input);
    checkInvariant(r, input, `fuzz #${i}`);
    assert.ok(r.shownLines <= MAX_LINES && r.omittedLines + r.shownLines >= r.totalLines - 0 || r.cutLine, `fuzz #${i}: line accounting`);
  }
});

// ---- cuts never split an emoji (a character outside the BMP is two UTF-16 units) ---------------------------------------

test('safeHead / safeTail: never end or start inside a surrogate pair, never longer than asked', () => {
  const s = 'a🙂b🙂';
  for (let n = 0; n <= s.length + 1; n++) {
    const h = safeHead(s, n);
    const t = safeTail(s, n);
    assert.ok(h.length <= n && t.length <= n, `n=${n}`);
    assert.ok(!LONE_SURROGATE.test(h) && !LONE_SURROGATE.test(t), `n=${n}: ${JSON.stringify([h, t])}`);
    assert.ok(s.startsWith(h) && s.endsWith(t));
  }
  assert.equal(safeHead('🙂🙂', 3), '🙂', 'one unit shorter instead of half an emoji');
  assert.equal(safeTail('🙂🙂', 3), '🙂');
  assert.equal(safeHead('abc', 2), 'ab');
  assert.equal(safeTail('abc', 2), 'bc');
  assert.equal(safeHead('abc', 9), 'abc');
  assert.equal(safeHead('abc', 0) + safeTail('abc', 0), '');
});

test('wellFormed: a lone half that was already in the input becomes U+FFFD; real pairs stay', () => {
  assert.equal(wellFormed('a\uD83D b'), 'a� b');
  assert.equal(wellFormed('a\uDE42 b'), 'a� b');
  assert.equal(wellFormed('🙂 ok'), '🙂 ok');
});

test('regression: a last line of 300 000 emojis, with and without a letter in front', () => {
  for (const lead of ['', 'a', 'ab']) {
    for (const explain of [false, true]) {
      const input = { cmd: 'cat e', output: `x\n${lead}${'🙂'.repeat(300_000)}`, exit: 1, cwd: '~/e', explain };
      const r = build(input);
      checkInvariant(r, input, `last line, lead ${JSON.stringify(lead)} explain=${explain}`);
      assert.equal(r.cutLine, true);
      assert.ok(r.text.includes('🙂'), 'the emojis that were kept are whole');
    }
  }
});

test('regression: a command "a" + 3 000 emojis and a folder of 300 emojis (with and without a letter first)', () => {
  for (const lead of ['', 'a', 'ab']) {
    const input = { cmd: `${lead}${'🙂'.repeat(3_000)}`, output: 'ok', exit: 2, cwd: `${lead}${'🙂'.repeat(300)}`, explain: true };
    const r = build(input);
    checkInvariant(r, input, `cmd+cwd, lead ${JSON.stringify(lead)}`);
    assert.match(r.text, /\(command cut\)/);
    assert.ok(r.text.includes('folder: …'), 'the folder was cut and says so');
  }
});

test('sweep of the cut points: command, folder and last line, with every alignment of a pair against the limit', () => {
  for (let lead = 0; lead < 4; lead++) {
    const a = 'a'.repeat(lead);
    // around the command limit (2 000), the folder limit (200) and, for the last line, a big range around the room left
    for (const n of [1995, 1998, 1999, 2000, 2001, 2002, 2003, 2010]) {
      const input = { cmd: `${a}${'🙂'.repeat(n)}`, output: 'x', exit: 1, cwd: '~', explain: true };
      checkInvariant(build(input), input, `cmd lead=${lead} n=${n}`);
    }
    for (const n of [95, 98, 99, 100, 101, 102, 150]) {
      const input = { cmd: 'x', output: 'x', exit: 1, cwd: `${a}${'🙂'.repeat(n)}`, explain: true };
      checkInvariant(build(input), input, `cwd lead=${lead} n=${n}`);
    }
    for (let n = 7_990; n <= 8_010; n++) { // 2 units each: the room for the last line falls between 15 980 and 16 020 units
      const input = { cmd: 'x', output: `${a}${'🙂'.repeat(n)}`, exit: 0, explain: false };
      checkInvariant(build(input), input, `last line lead=${lead} n=${n}`);
    }
  }
});

test('the folded preview line never ends in half an emoji either', () => {
  for (let lead = 0; lead < 3; lead++) {
    const c = clip(`${'a'.repeat(lead)}${'🙂'.repeat(300)}`, 50);
    assert.ok(!LONE_SURROGATE.test(c) && c.length <= 50 && c.endsWith('…'), JSON.stringify(c));
  }
});
