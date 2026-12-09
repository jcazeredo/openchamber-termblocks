import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createStreamParser } from '../src/service/stream.ts';

const run = (chunks) => {
  const ev = [];
  const feed = createStreamParser({
    output: (t) => ev.push(['out', t]),
    cmdStart: () => ev.push(['C']),
    cmdEnd: (code, cwd) => ev.push(['D', code, cwd]),
    fullscreen: (on) => ev.push(['fs', on]),
  });
  for (const c of chunks) feed(c);
  return ev;
};
const joinOut = (ev) => ev.filter((e) => e[0] === 'out').map((e) => e[1]).join('');

test('markers split text into the right segments', () => {
  const ev = run(['\x1b]133;C\x07hi\r\n\x1b]133;D;1;/tmp/a b\x07prompt']);
  assert.deepEqual(ev, [['C'], ['out', 'hi\r\n'], ['D', 1, '/tmp/a b'], ['out', 'prompt']]);
});

test('a cwd with semicolons survives', () => {
  assert.deepEqual(run(['\x1b]133;D;0;/a;b;c\x07']), [['D', 0, '/a;b;c']]);
});

test('a marker split across chunks is reassembled byte by byte', () => {
  const text = 'a\x1b]133;D;7;/x\x07b\x1b[31mred\x1b[0m';
  const ev = run([...text]);
  assert.deepEqual(ev.filter((e) => e[0] !== 'out'), [['D', 7, '/x']]);
  assert.equal(joinOut(ev), 'ab\x1b[31mred\x1b[0m');
});

test('other OSC (title, hyperlink) are dropped, ST terminator works', () => {
  const ev = run(['x\x1b]0;my title\x07y\x1b]8;;http://e.com\x1b\\z']);
  assert.equal(joinOut(ev), 'xyz');
});

test('alternate screen: output is dropped until it ends', () => {
  const ev = run(['a\x1b[?1049hGARBAGE\x1b[2Jmore\x1b[?1049lb']);
  assert.equal(joinOut(ev), 'ab');
  assert.deepEqual(ev.filter((e) => e[0] === 'fs'), [['fs', true], ['fs', false]]);
});

test('plain CSI (colors, erase line) passes through', () => {
  assert.equal(joinOut(run(['\r\x1b[K\x1b[1;38;5;31mx\x1b[0m'])), '\r\x1b[K\x1b[1;38;5;31mx\x1b[0m');
});

test('a lone trailing ESC is held, not lost', () => {
  const ev = run(['ab\x1b', '[32mok']);
  assert.equal(joinOut(ev), 'ab\x1b[32mok');
});

// ---- an OSC that is never terminated must not swallow the marker that closes the block ------------------------------------------

const events = (chunks) => {
  const ev = [];
  const feed = createStreamParser({
    output: (t) => ev.push(['out', t]), cmdStart: () => ev.push(['C']), cmdEnd: (c, d) => ev.push(['D', c, d]), fullscreen: (on) => ev.push(['fs', on]),
    snapshot: (b) => ev.push(['snap', b.length]),
  });
  for (const c of chunks) feed(c);
  return ev;
};
const text = (ev) => ev.filter((e) => e[0] === 'out').map((e) => e[1]).join('');
const ds = (ev) => ev.filter((e) => e[0] === 'D');
const D = '\x1b]133;D;0;/tmp\x07';

test('unterminated OSC then a line break: the text goes on, the block closes (printf "pre-\\033]133;Z;abc-after\\n")', () => {
  const ev = events(['\x1b]133;C\x07pre-\x1b]133;Z;abc-after\n' + D + 'PROMPT']);
  assert.deepEqual(ds(ev), [['D', 0, '/tmp']]);
  assert.ok(text(ev).startsWith('pre-'), JSON.stringify(text(ev)));
  assert.ok(text(ev).includes('abc-after\n'), 'what followed the broken OSC is shown as text (the introducer is dropped)');
  assert.ok(!text(ev).includes('\x1b'), 'no raw escape left over');
  assert.equal(text(ev).includes('PROMPT'), true, '(what comes after D is the caller\'s to ignore, as before)');
});

test('unterminated OSC title (ESC ] 0 ; title \\n), CR, CAN and SUB all abandon it', () => {
  for (const brk of ['\n', '\r', '\r\n', '\x18', '\x1a']) {
    const ev = events([`x\x1b]0;tïtle${brk}after${D}`]);
    assert.deepEqual(ds(ev), [['D', 0, '/tmp']], JSON.stringify(brk));
    assert.ok(text(ev).startsWith('x0;tïtle'), JSON.stringify(text(ev)));
  }
});

test('unterminated OSC then the real marker with no line break between: the ESC that starts it abandons the OSC', () => {
  const ev = events([`pre-\x1b]0;title${D}`]);
  assert.deepEqual(ds(ev), [['D', 0, '/tmp']]);
  assert.equal(text(ev), 'pre-0;title');
  // two broken ones in a row, and one that is fine in between
  const ev2 = events([`a\x1b]0;x\x1b]8;;http://l\x07b\x1b]2;y${D}`]);
  assert.deepEqual(ds(ev2), [['D', 0, '/tmp']]);
  assert.equal(text(ev2), 'a0;xb2;y');
});

test('terminated OSC are untouched: BEL and ST, with the marker right after', () => {
  assert.equal(text(events(['a\x1b]0;title\x07b\x1b]8;;http://x\x1b\\c'])), 'abc');
  const ev = events([`\x1b]133;C\x07o\x1b]133;D;3;/a b\x1b\\`]);
  assert.deepEqual(ev, [['C'], ['out', 'o'], ['D', 3, '/a b']]);
});

test('an OSC cut at every position between two chunks gives the same events as in one piece', () => {
  const streams = [
    `\x1b]133;C\x07pre-\x1b]133;Z;abc-after\n${D}PROMPT`,
    `a\x1b]0;title\x07b${D}`,
    `a\x1b]8;;http://x\x1b\\b${D}`,
    `a\x1b]0;broken\x1b]133;C\x07z${D}`,
    `a\x1b[32mgreen\x1b[0m\x1b]0;t\x07${D}`,
  ];
  for (const st of streams) {
    const whole = events([st]);
    for (let i = 1; i < st.length; i++) {
      const cut = events([st.slice(0, i), st.slice(i)]);
      assert.equal(text(cut), text(whole), `cut at ${i} of ${JSON.stringify(st)}`);
      assert.deepEqual(cut.filter((e) => e[0] !== 'out'), whole.filter((e) => e[0] !== 'out'), `cut at ${i}`);
    }
    // and byte by byte
    const bytes = events([...st]);
    assert.equal(text(bytes), text(whole), `byte by byte ${JSON.stringify(st)}`);
    assert.deepEqual(bytes.filter((e) => e[0] !== 'out'), whole.filter((e) => e[0] !== 'out'));
  }
});

test('an ESC at the very end of a chunk inside an OSC waits for the next chunk (it may be ST)', () => {
  assert.deepEqual(events(['\x1b]133;D;0;/x\x1b', '\\']), [['D', 0, '/x']]);
  assert.deepEqual(events(['\x1b]0;t\x1b', ']133;D;5;/y\x07']).filter((e) => e[0] === 'D'), [['D', 5, '/y']], 'the ESC turned out to start the marker');
});

test('an OSC that grows past 4096 characters without an end is abandoned as text; 133;X may be long; the marker after is seen', () => {
  const long = 'T'.repeat(6000);
  const ev = events([`\x1b]0;${long}`, `more${D}`]);
  assert.deepEqual(ds(ev), [['D', 0, '/tmp']]);
  assert.ok(text(ev).length >= 4000 && text(ev).startsWith('0;TTT'), 'what was held came back as text');
  assert.equal(text(ev).includes('\x1b'), false);
  // in pieces of 1000 characters, the memory held never goes past the limit
  const pieces = []; for (let i = 0; i < 20; i++) pieces.push('T'.repeat(1000));
  assert.deepEqual(ds(events([`\x1b]0;`, ...pieces, D])), [['D', 0, '/tmp']]);
  const b64 = 'A'.repeat(150_000);
  const x = events([`\x1b]133;X;${b64}\x07`]);
  assert.deepEqual(x, [['snap', 150_000]]);
});

test('malformed CSI and ESC ESC do not hide a marker either', () => {
  for (const junk of ['\x1b[', '\x1b[12;', '\x1b[\x1b', '\x1b[1\n', '\x1b\x1b', '\x1b(', '\x1b[é', '\x1b\x1b\x1b']) {
    const ev = events([`x${junk}${D}`]);
    assert.deepEqual(ds(ev), [['D', 0, '/tmp']], JSON.stringify(junk));
  }
  // real CSI sequences are still kept for the view
  assert.equal(text(events(['\x1b[1;32mok\x1b[0m\x1b[2K\x1b[?25l'])), '\x1b[1;32mok\x1b[0m\x1b[2K\x1b[?25l');
  assert.deepEqual(events(['\x1b[?1049h', 'x', '\x1b[?1049l']).filter((e) => e[0] === 'fs'), [['fs', true], ['fs', false]]);
});

test('fuzz: after ANY input, a real OSC 133;D closes the block (the parser never stays stuck), in any chunking', () => {
  let seed = 424242;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const atoms = ['\x1b', '\x1b]', '\x1b[', '\x1b\\', '\x07', '\n', '\r', '\x18', '\x1a', ']', '[', '\\', ';', '133', 'D', 'X', 'C', '0', '1', '2', 'a', 'é', '😀', ' ', '\x1b]133;', '\x1b]133;X;', '\x1b]0;', '\x1b]8;;', '\x1b(', '?1049h', 'A'.repeat(300), '\x00', '\x7f', '\x9d', '\x9c'];
  for (let n = 0; n < 6000; n++) {
    let junk = '';
    const len = Math.floor(rnd() * 14);
    for (let i = 0; i < len; i++) junk += atoms[Math.floor(rnd() * atoms.length)];
    const stream = `${junk}\x1b]133;D;0;/ok\x1b\\`;
    const chunks = [];
    for (let i = 0; i < stream.length;) { const step = 1 + Math.floor(rnd() * 12); chunks.push(stream.slice(i, i + step)); i += step; }
    const ev = events(chunks);
    const lastD = ds(ev).at(-1);
    assert.deepEqual(lastD, ['D', 0, '/ok'], `junk ${JSON.stringify(junk)} chunks ${JSON.stringify(chunks)}`);
    assert.ok(!text(events([stream])).includes('\x1b]'), 'no OSC introducer reaches the output');
  }
});

// ---- the cwd in the D marker: percent-encoded by the hooks, decoded here -----------------------------------------------------------

import { cleanCwd, CWD_MAX, decodeCwd, encodeCwd, parseReportedCwd } from '../src/core/cwd.ts';

const HOSTILE = ['/tmp/nl\ndir', '/tmp/cr\rdir', '/tmp/esc\x1bdir', '/tmp/esc\x1b\\dir', '/tmp/can\x18dir', '/tmp/sub\x1adir', '/tmp/bel\x07dir', '/tmp/tab\tdir', '/tmp/semi;colon', '/tmp/100%', '/tmp/%41%0A', '/tmp/%25', '/tmp/a b é ü 日本 😀', '/tmp/del\x7fdir', '/tmp/\x01\x02\x1f', '/tmp/;;;', '/tmp/ESC]133;D;0;/evil\x07'];

test('cwd: encode/decode round trip is exact for hostile folder names; a plain folder is sent unchanged', () => {
  for (const c of HOSTILE) {
    const e = encodeCwd(c);
    assert.ok(!/[\u0000-\u001f\u007f;]/.test(e), `nothing that can break the marker is left: ${JSON.stringify(e)}`);
    assert.equal(decodeCwd(e), c, JSON.stringify(c));
  }
  for (const c of ['/tmp/plain', '/Users/example/My Docs', '/tmp/é ü 日本 😀', '/', '/tmp/a-b_c.d+e@f,g:h']) assert.equal(encodeCwd(c), c, 'unchanged');
  assert.equal(encodeCwd('/a%b;c\nd'), '/a%25b%3Bc%0Ad');
});

test('cwd: only what the hooks encode is decoded (%41 stays), a raw cwd from an older hook or a forged marker is accepted as it is', () => {
  assert.equal(decodeCwd('/tmp/%41'), '/tmp/%41');
  assert.equal(decodeCwd('/tmp/%zz%'), '/tmp/%zz%');
  assert.equal(decodeCwd('/tmp/%0a%0A%1b%7F%25%3b%3B'), '/tmp/\n\n\x1b\x7f%;;');
  assert.equal(decodeCwd('/tmp/%2541'), '/tmp/%41', 'a literal %41 in a folder name is sent as %2541 and comes back right');
  assert.equal(parseReportedCwd('/legacy/raw cwd/é'), '/legacy/raw cwd/é');
});

test('cwd: checked before use: a string, no NUL, at most 4096 UTF-16 units (longer: ignored, not cut), well-formed', () => {
  for (const bad of [undefined, null, 5, {}, [], '', 'a\u0000b', '%00', '/x/%00y']) assert.equal(typeof bad === 'string' ? parseReportedCwd(bad) : cleanCwd(bad), null, JSON.stringify(bad));
  assert.equal(parseReportedCwd(`/${'a'.repeat(CWD_MAX - 1)}`).length, CWD_MAX, 'exactly 4096 is fine');
  assert.equal(parseReportedCwd(`/${'a'.repeat(CWD_MAX)}`), null, '4097 is ignored');
  assert.equal(parseReportedCwd(`/${'a'.repeat(5000)}`), null);
  assert.equal(parseReportedCwd(encodeCwd(`/${'\n'.repeat(CWD_MAX)}`)), null, 'too long AFTER decoding');
  assert.equal(parseReportedCwd(encodeCwd(`/${'\n'.repeat(CWD_MAX - 1)}`)).length, CWD_MAX);
  assert.equal(parseReportedCwd('/x/\ud800/y'), '/x/\ufffd/y', 'a lone half becomes U+FFFD');
});

test('stream: D with an encoded hostile cwd closes the block with the exact folder; a raw legacy cwd still does; junk gives "" (keep the old folder)', () => {
  for (const c of HOSTILE) {
    const ev = events([`\x1b]133;C\x07out\x1b]133;D;3;${encodeCwd(c)}\x07\x1b]133;X;QQ==\x07PROMPT`]);
    assert.deepEqual(ds(ev), [['D', 3, c]], JSON.stringify(c));
    assert.equal(text(ev), 'outPROMPT');
  }
  assert.deepEqual(ds(events([`\x1b]133;D;0;/raw/legacy dir\x07`])), [['D', 0, '/raw/legacy dir']]);
  assert.deepEqual(ds(events([`\x1b]133;D;0;/raw;semi\x07`])), [['D', 0, '/raw;semi']], 'a forged marker with a ; in it');
  assert.deepEqual(ds(events([`\x1b]133;D;0;%00\x07`])), [['D', 0, '']]);
  assert.deepEqual(ds(events([`\x1b]133;D;0;${'x'.repeat(3000)}\x07`])).map((d) => d[2].length), [3000]);
  assert.deepEqual(ds(events([`\x1b]133;D;0;${'x'.repeat(5000)}\x07`])), [['D', 0, '']], 'a folder over 4096 is ignored (the old one stays), the block closes');
  assert.deepEqual(ds(events([`\x1b]133;D;0\x07`])), [['D', 0, '']]);
  // split at every position
  const whole = `\x1b]133;D;0;${encodeCwd('/tmp/nl\ndir;%')}\x07`;
  for (let i = 1; i < whole.length; i++) assert.deepEqual(ds(events([whole.slice(0, i), whole.slice(i)])), [['D', 0, '/tmp/nl\ndir;%']], `cut ${i}`);
});

test('stream: a prompt printed after D (p10k-like) and an abandoned OSC before D: the legit D is still recognised and what follows is just output', () => {
  const ev = events([`\x1b]133;C\x07out\x1b]133;D;0;/a\x07\x1b[1m~/code\x1b[0m  main ❯ \x1b]0;title\nmore\x1b]133;D;0;/b\x07`]);
  assert.deepEqual(ds(ev), [['D', 0, '/a'], ['D', 0, '/b']]);
});

test('fuzz: a D whose cwd is hostile, raw or encoded, after any junk: encoded always closes with the exact folder; raw never leaves the parser stuck', () => {
  let seed = 31337;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const bits = ['\n', '\r', '\x1b', '\x18', '\x1a', '\x07', ';', '%', '%0A', '%1B', 'a', 'é', '😀', ' ', '\x1b\\', '\x1b]', '/', '\t', '\x00', '\x7f'];
  const junkAtoms = ['\x1b', '\x1b]', '\x1b]52;', '\x1b]8;;', '\x1b[', '\n', 'x', '\x1b]133;', '\x1b]0;'];
  for (let n = 0; n < 4000; n++) {
    let cwd = '/f';
    for (let i = 0, k = Math.floor(rnd() * 8); i < k; i++) cwd += bits[Math.floor(rnd() * bits.length)];
    if (cwd.includes('\x00')) cwd = cwd.replaceAll('\x00', '_');
    let junk = '';
    for (let i = 0, k = Math.floor(rnd() * 6); i < k; i++) junk += junkAtoms[Math.floor(rnd() * junkAtoms.length)];
    const split = (st) => { const ch = []; for (let i = 0; i < st.length;) { const step = 1 + Math.floor(rnd() * 9); ch.push(st.slice(i, i + step)); i += step; } return ch; };
    const enc = `${junk}\x1b]133;D;0;${encodeCwd(cwd)}\x07`;
    assert.deepEqual(ds(events(split(enc))).at(-1), ['D', 0, cwd], `encoded ${JSON.stringify([junk, cwd])}`);
    // raw (an old hook or a forged marker): whatever the parser makes of it, the NEXT legitimate marker closes the block
    const raw = `${junk}\x1b]133;D;0;${cwd}\x07\x1b]133;D;5;/after\x1b\\`;
    assert.deepEqual(ds(events(split(raw))).at(-1), ['D', 5, '/after'], `raw ${JSON.stringify([junk, cwd])}`);
  }
});

// ---- limits per kind of OSC ---------------------------------------------------------------------------------------------------------

const feedSize = (body, chunk = 4096) => { const st = `pre-\x1b]${body}\x07post${D}`; const ch = []; for (let i = 0; i < st.length; i += chunk) ch.push(st.slice(i, i + chunk)); return events(ch); };

test('OSC 52 (clipboard) up to 262144 characters and OSC 8 (hyperlink) up to 16384 are swallowed, never shown; past the limit they are abandoned and the block still closes', () => {
  for (const [name, body, shown] of [
    ['OSC 52 6 KB', `52;c;${'A'.repeat(6 * 1024)}`, 'pre-post'],
    ['OSC 52 100 KB', `52;c;${'B'.repeat(100 * 1024)}`, 'pre-post'],
    ['OSC 52 near the limit', `52;c;${'C'.repeat(262_144 - 6)}`, 'pre-post'],
    ['OSC 8 10 KB URL', `8;;http://example.com/${'u'.repeat(10 * 1024)}`, 'pre-post'],
    ['OSC 8 near the limit', `8;id=1;http://x/${'u'.repeat(16_384 - 20)}`, 'pre-post'],
  ]) {
    for (const chunk of [100, 4096, 70_000]) {
      const ev = feedSize(body, chunk);
      assert.equal(text(ev), shown, `${name} chunk ${chunk}`);
      assert.deepEqual(ds(ev), [['D', 0, '/tmp']], name);
    }
  }
  for (const [name, body, min] of [
    ['OSC 52 300 KB', `52;c;${'D'.repeat(300 * 1024)}`, 262_000],
    ['OSC 8 20 KB', `8;;http://example.com/${'u'.repeat(20 * 1024)}`, 16_000],
    ['OSC 0 6 KB (not a long kind)', `0;${'t'.repeat(6 * 1024)}`, 4000],
  ]) {
    const ev = feedSize(body, 4096);
    assert.deepEqual(ds(ev), [['D', 0, '/tmp']], `${name}: the block still closes`);
    assert.ok(text(ev).length >= min && text(ev).startsWith('pre-'), `${name}: what was held comes back as text (${text(ev).length})`);
    assert.equal(text(ev).includes('\x1b'), false);
  }
});

test('a long OSC arriving byte by byte is not rescanned from its start every time (linear, not quadratic)', () => {
  const body = `\x1b]52;c;${'A'.repeat(200_000)}\x07z${D}`;
  const feed = createStreamParser({ output: () => {}, cmdStart: () => {}, cmdEnd: () => {}, fullscreen: () => {} });
  const t0 = performance.now();
  for (let i = 0; i < body.length; i += 7) feed(body.slice(i, i + 7));
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms for 200 KB in 7-character pieces`);
});

// ---- the D marker has a bigger limit, because of the folder in it -------------------------------------------------------------------

const pieces = (st, n) => { if (n === 0) return [st]; const ch = []; for (let i = 0; i < st.length; i += n) ch.push(st.slice(i, i + n)); return ch; };

test('D with a folder of exactly 4096 characters, plain or all control bytes (12 288 after encoding), closes the block with the exact folder, in any chunking', () => {
  const plain = `/${'a'.repeat(4095)}`;
  const ctl = `/${'\n\x1b\x18\r'.repeat(1023)}\x01\x02\x03`; // 1 + 4092 + 3 = 4096
  const mixed = `/${'é;%\n😀'.repeat(600)}`.slice(0, 4096);
  assert.equal(plain.length, 4096); assert.equal(ctl.length, 4096);
  for (const [name, cwd] of [['plain', plain], ['controls', ctl], ['mixed', mixed]]) {
    const wire = `\x1b]133;C\x07out\x1b]133;D;0;${encodeCwd(cwd)}\x07PROMPT`;
    if (name === 'controls') assert.ok(wire.length > 12_288 && wire.length < 16_384, `${wire.length}`);
    for (const n of [0, 1, 7, 4096]) {
      const ev = events(pieces(wire, n));
      assert.deepEqual(ds(ev), [['D', 0, cwd]], `${name} chunk ${n}`);
      assert.equal(text(ev), 'outPROMPT', `${name} chunk ${n}: nothing of the marker is shown`);
    }
  }
});

test('D with a folder over 4096 once decoded: the block closes, the folder is ignored (the old one stays); a D over its limit is abandoned and the next D closes; other markers keep 4096', () => {
  const big = `/${'x'.repeat(4999)}`;
  for (const n of [0, 1, 7, 4096]) {
    const ev = events(pieces(`out\x1b]133;D;3;${encodeCwd(big)}\x07`, n));
    assert.deepEqual(ds(ev), [['D', 3, '']], `chunk ${n}`);
    assert.equal(text(ev), 'out');
  }
  const huge = `\x1b]133;D;0;${'y'.repeat(17_000)}`; // no terminator, longer than the D limit
  for (const n of [0, 7, 4096]) {
    const ev = events(pieces(`pre-${huge}${D}`, n));
    assert.deepEqual(ds(ev), [['D', 0, '/tmp']], `chunk ${n}: the next D closes the block`);
    assert.ok(text(ev).startsWith('pre-') && text(ev).length > 16_000, 'what was held is shown as text');
  }
  // 133;C/A/B and the rest keep the small limit: a 5000-character one is abandoned
  for (const kind of ['133;C', '133;A', '133;B', '133;Z']) {
    const ev = events([`\x1b]${kind};${'z'.repeat(5000)}${D}`]);
    assert.deepEqual(ds(ev), [['D', 0, '/tmp']], kind);
    assert.ok(text(ev).length >= 4000, `${kind}: shown as text`);
  }
});

test('long OSC arriving in tiny pieces: the cost grows linearly (1-byte pieces of a 262 144-character OSC 52, and twice that)', () => {
  const run = (len, step) => {
    const body = `\x1b]52;c;${'A'.repeat(len)}\x07z${D}`;
    const feed = createStreamParser({ output: () => {}, cmdStart: () => {}, cmdEnd: () => {}, fullscreen: () => {} });
    const t0 = performance.now();
    for (let i = 0; i < body.length; i += step) feed(body.slice(i, i + step));
    return performance.now() - t0;
  };
  const a = run(130_000, 1);
  const b = run(260_000, 1);
  assert.ok(b < 1500 && a < 1500, `${a.toFixed(0)} ms / ${b.toFixed(0)} ms`);
  assert.ok(b < a * 4 + 50, `doubling the size must not cost 4x or more: ${a.toFixed(0)} -> ${b.toFixed(0)} ms`);
  // and the result is the same as in one piece
  const whole = events([`\x1b]52;c;${'A'.repeat(50_000)}\x07z${D}`]);
  const bytes = events([...`\x1b]52;c;${'A'.repeat(50_000)}\x07z${D}`]);
  assert.deepEqual(bytes, whole);
});
