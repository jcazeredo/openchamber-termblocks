import assert from 'node:assert/strict';
import { test } from 'node:test';

import os from 'node:os';

import { createSearcher, fuzzyMatch, fuzzySearch, highlightParts, MAX_MATCH_CHARS } from '../src/core/fuzzy.ts';
import { HISTFILE_TAIL_BYTES, parseHistfile, unmetafy } from '../src/core/histfile.ts';
import {
  commandsNewestFirst, dedupeHistory, ghostAllowed, ghostFor, HISTORY_ENTRY_MAX, HISTORY_MAX, isAcceptKey, resolveRight, resolveTab, suggestFor,
} from '../src/core/suggest.ts';

const enc = (s) => new TextEncoder().encode(s);
const texts = (r) => r.map((x) => x.text);

// ---- fuzzy ---------------------------------------------------------------------------------------------------------

test('fuzzy: a query matches when its letters appear in order, ignoring case; positions point at them', () => {
  const m = fuzzyMatch('gps', 'git push --force');
  assert.deepEqual(m.positions.map((p) => 'git push --force'[p]), ['g', 'p', 's']);
  assert.ok(fuzzyMatch('GIT', 'git status'));
  assert.ok(fuzzyMatch('git', 'GIT STATUS'));
  assert.equal(fuzzyMatch('xyz', 'git status'), null);
  assert.equal(fuzzyMatch('tig', 'git'), null, 'order matters');
  assert.equal(fuzzyMatch('gitt', 'git'), null, 'a letter cannot be used twice');
  assert.equal(fuzzyMatch('longer than the text', 'x'), null);
  assert.deepEqual(fuzzyMatch('', 'anything'), { score: 0, positions: [] });
});

test('fuzzy: consecutive letters and word starts beat scattered ones', () => {
  const r = fuzzySearch('pu', ['pip uninstall x', 'git push', 'xpxux', 'npm publish']);
  const order = texts(r);
  assert.ok(order.indexOf('xpxux') > order.indexOf('git push'), 'scattered inside a word is last');
  const a = fuzzyMatch('st', 'git status');
  const b = fuzzyMatch('st', 'gxit xxxxsxxxt');
  assert.ok(a.score > b.score);
  assert.ok(fuzzyMatch('gs', 'git status').score > fuzzyMatch('gs', 'agxsx').score, 'word starts');
  assert.ok(fuzzyMatch('ds', 'docs/sub').score > fuzzyMatch('ds', 'adxsx').score, 'after a slash');
});

test('fuzzy: the best layout is found, not the first one (positions of a repeated letter)', () => {
  const t = 'a_long_aaaa_abc';
  const m = fuzzyMatch('abc', t);
  assert.deepEqual(m.positions, [12, 13, 14], 'the consecutive "abc" at the end, not the first "a"');
});

test('fuzzy: equal scores keep the input order, which is newest first', () => {
  const r = fuzzySearch('ls', ['ls -la', 'ls -la', 'ls -la']);
  assert.deepEqual(r.map((x) => x.index), [0, 1, 2]);
  const r2 = fuzzySearch('make', ['make build', 'make test']);
  assert.equal(r2[0].text, 'make build', 'the more recent one first');
  assert.equal(fuzzySearch('make', ['make test', 'make build'])[0].text, 'make test');
});

test('fuzzy: an empty query returns the most recent entries untouched; the limit applies', () => {
  const items = Array.from({ length: 100 }, (_, i) => `cmd ${i}`);
  const r = fuzzySearch('', items, 10);
  assert.deepEqual(r.map((x) => x.index), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(r.every((x) => x.positions.length === 0));
  assert.equal(fuzzySearch('cmd', items, 7).length, 7);
});

test('fuzzy: case-insensitive, also for letters with accents; lowercasing never shifts positions', () => {
  assert.ok(fuzzyMatch('cafe', 'CAFE com leite'));
  assert.deepEqual(fuzzyMatch('ç', 'Façade FAÇADE').positions.length, 1);
  const t = 'İstanbul x'; // "İ".toLowerCase() is two code units: positions must still index the original text
  const m = fuzzyMatch('x', t);
  assert.equal(t[m.positions[0]], 'x');
});

test('fuzzy: long commands are matched on their start only, and huge queries do not blow up', () => {
  const long = `${'a'.repeat(MAX_MATCH_CHARS)}zzz`;
  assert.equal(fuzzyMatch('zzz', long), null, 'beyond the cut');
  assert.ok(fuzzyMatch('a'.repeat(100), long));
  assert.ok(fuzzyMatch('b'.repeat(500), 'b'.repeat(500)) !== undefined);
});

test('highlight: parts alternate between matched and plain text and rebuild the original', () => {
  const t = 'git push';
  const parts = highlightParts(t, [0, 1, 4]);
  assert.deepEqual(parts, [{ text: 'gi', hit: true }, { text: 't ', hit: false }, { text: 'p', hit: true }, { text: 'ush', hit: false }]);
  assert.equal(parts.map((p) => p.text).join(''), t);
  assert.deepEqual(highlightParts('abc', []), [{ text: 'abc', hit: false }]);
});

// ---- the optimised matcher gives the same answers as the plain one -----------------------------------------------------------

// The plain (unoptimised) matcher of the first version, kept here as the reference: UTF-16 units, full matrices.
const ref = (query, text) => {
  const q = [...query.slice(0, 64)].map((c) => c.toLowerCase()); const raw = text.slice(0, MAX_MATCH_CHARS);
  const n = q.length; const m = raw.length; if (n === 0) return { score: 0, positions: [] }; if (n > m) return null;
  const t = [...raw].map((c) => c.toLowerCase()); const NEG = -Infinity;
  const bon = (p, c) => (p === '/' ? 0.9 : p === '-' || p === '_' || p === ' ' || p === ':' ? 0.8 : p === '.' ? 0.6 : p >= 'a' && p <= 'z' && c >= 'A' && c <= 'Z' ? 0.7 : 0);
  const bonus = Array.from({ length: m }, (_, j) => bon(j === 0 ? '/' : raw[j - 1], raw[j]));
  const D = Array.from({ length: n }, () => new Array(m).fill(NEG)); const M = Array.from({ length: n }, () => new Array(m).fill(NEG));
  for (let i = 0; i < n; i++) { let prev = NEG; const gap = i === n - 1 ? 0 : -0.01;
    for (let j = 0; j < m; j++) {
      if (q[i] === t[j]) { let s = NEG; if (i === 0) s = j * -0.005 + bonus[j]; else if (j > 0) s = Math.max(M[i - 1][j - 1] + bonus[j], D[i - 1][j - 1] + 1.0); D[i][j] = s; prev = Math.max(s, prev + gap); } else { D[i][j] = NEG; prev += gap; }
      M[i][j] = prev; } }
  if (M[n - 1][m - 1] === NEG) return null;
  const positions = new Array(n); let required = false;
  for (let i = n - 1, j = m - 1; i >= 0; i--) for (; j >= 0; j--) if (D[i][j] !== NEG && (required || D[i][j] === M[i][j])) { required = i > 0 && j > 0 && M[i][j] === D[i - 1][j - 1] + 1.0; positions[i] = j--; break; }
  return { score: M[n - 1][m - 1], positions };
};

test('fuzzy: the optimised matcher returns exactly what the plain reference returns (3000 random pairs)', () => {
  let seed = 99; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const alphabet = 'abcdefgxyz /-_.:ABCXYZ0123';
  const str = (len) => Array.from({ length: len }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join('');
  let matched = 0;
  for (let i = 0; i < 3000; i++) {
    const text = str(1 + Math.floor(rnd() * 120));
    const query = rnd() < 0.7 ? [...text].filter(() => rnd() < 0.3).slice(0, 10).join('') || 'a' : str(1 + Math.floor(rnd() * 5));
    const a = fuzzyMatch(query, text); const b = ref(query, text);
    assert.equal(a === null, b === null, `${JSON.stringify([query, text])}`);
    if (a) { matched++; assert.ok(Math.abs(a.score - b.score) < 1e-9, `score ${a.score} vs ${b.score} for ${JSON.stringify([query, text])}`); assert.deepEqual(a.positions, b.positions, JSON.stringify([query, text])); }
  }
  assert.ok(matched > 1500, `only ${matched} pairs matched: the comparison would prove little`);
});

test('searcher: typing key by key (reusing the matches of the shorter query) equals searching from scratch, also after backspaces', () => {
  let seed = 5; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const words = ['git', 'push', 'pull', 'status', 'npm', 'run', 'build', 'docker', 'compose', 'up', 'ls', '-la', 'src/core', 'cd', 'kubectl', 'get', 'pods'];
  const items = Array.from({ length: 600 }, () => Array.from({ length: 2 + Math.floor(rnd() * 5) }, () => words[Math.floor(rnd() * words.length)]).join(' '));
  const s = createSearcher(items);
  const summary = (r) => r.map((x) => [x.index, +x.score.toFixed(9), x.positions]);
  for (const typed of ['gitp', 'kubectl g', 'npm run b', 'dcu', 'src/c', 'zzz']) {
    for (let i = 1; i <= typed.length; i++) assert.deepEqual(summary(s.search(typed.slice(0, i), 30)), summary(fuzzySearch(typed.slice(0, i), items, 30)), `${typed.slice(0, i)} (growing)`);
    for (let i = typed.length - 1; i >= 1; i--) assert.deepEqual(summary(s.search(typed.slice(0, i), 30)), summary(fuzzySearch(typed.slice(0, i), items, 30)), `${typed.slice(0, i)} (backspace)`);
  }
});

// ---- characters outside the BMP are matched whole (code points), never by their halves ------------------------------------------

const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

test('fuzzy: an emoji query matches that emoji, and never another emoji that shares one half of the pair', () => {
  assert.equal(fuzzyMatch('😀', '😂🈀'), null, 'U+1F600 shares no half with U+1F602 / U+1F200 as a character');
  assert.equal(fuzzyMatch('😀', '😀').positions.length, 1);
  // "😀" = D83D DE00, "😂" = D83D DE02, "🈀" = D83C DE00: they share the high half (D83D) or the low half (DE00)
  for (const other of ['😂', '🈀', '😂🈀', '\uD83D', '\uDE00']) assert.equal(fuzzyMatch('😀', other), null, JSON.stringify(other));
  const m = fuzzyMatch('a😀b', 'xa😂y😀zb');
  assert.deepEqual(m.positions.map((p) => 'xa😂y😀zb'.slice(p, p + (p === 5 ? 2 : 1))), ['a', '😀', 'b'], 'positions point at the first unit of each character');
});

test('fuzzy: positions never separate a surrogate pair, and highlights keep a matched emoji whole', () => {
  const text = 'run 😀 now 😂 done';
  const m = fuzzyMatch('😂d', text);
  for (const p of m.positions) assert.ok(!/[\uDC00-\uDFFF]/.test(text[p]), `position ${p} points inside a pair`);
  const parts = highlightParts(text, m.positions);
  assert.equal(parts.map((x) => x.text).join(''), text);
  for (const part of parts) assert.ok(!LONE.test(part.text), JSON.stringify(part.text));
  assert.deepEqual(parts.filter((x) => x.hit).map((x) => x.text), ['😂', 'd']);
  assert.deepEqual(highlightParts('a😀b', [1]), [{ text: 'a', hit: false }, { text: '😀', hit: true }, { text: 'b', hit: false }]);
  assert.deepEqual(highlightParts('a\uD83Db', [1]).map((x) => x.text).join(''), 'a\uD83Db', 'a lone half in the text is carried as it is');
});

test('fuzzy: emoji in the middle of long commands, case folding and positions stay consistent', () => {
  const r = fuzzySearch('é😀', ['echo É 😀', 'plain', 'é only']);
  assert.deepEqual(r.map((x) => x.text), ['echo É 😀']);
  assert.ok(!LONE.test(highlightParts(r[0].text, r[0].positions).map((x) => x.text).join('|')));
});

// ---- speed -------------------------------------------------------------------------------------------------------------------

const synthetic = (count, minChars, maxChars, seed0) => {
  let seed = seed0; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const words = ['git', 'push', 'pull', 'status', 'commit', 'npm', 'run', 'build', 'test', 'docker', 'compose', 'up', 'kubectl', 'get', 'pods', '-n', 'default', 'ls', '-la', 'src/core', 'cd', '~/code/blocks', 'curl', '-sS', '--header', 'Authorization:', 'Bearer', 'https://api.example.com/v1/items?limit=100', 'jq', '.items[]', '|', '&&', 'find', '.', '-name', '"*.ts"', '-exec', 'grep', '-n', 'TODO', '{}', ';'];
  return Array.from({ length: count }, () => { const target = minChars + Math.floor(rnd() * (maxChars - minChars)); let t = ''; while (t.length < target) t += (t ? ' ' : '') + words[Math.floor(rnd() * words.length)]; return t.slice(0, target); });
};
const timeTyping = (items, typed) => {
  const s = createSearcher(items);
  const per = [];
  for (let i = 1; i <= typed.length; i++) { const t0 = performance.now(); s.search(typed.slice(0, i), 50); per.push(performance.now() - t0); }
  return per;
};

test('fuzzy: 5000 commands, typing a query key by key: measured on short commands (20-140 chars) and long ones (480-4000 chars)', () => {
  const lines = [];
  const limits = { short: 0, long: 0 };
  for (const [name, items] of [['short 20-140', synthetic(5000, 20, 140, 11)], ['long 480-4000', synthetic(5000, 480, 4000, 12)]]) {
    timeTyping(items.slice(0, 300), 'warm up'); // warm the JIT
    const t0 = performance.now(); const s = createSearcher(items); const prep = performance.now() - t0;
    const worsts = [];
    for (const typed of ['kubectl get pods', 'curl bearer', 'npm run b', 'gps', 'zzzz']) { const per = timeTyping(items, typed); worsts.push(Math.max(...per)); }
    const worst = Math.max(...worsts);
    limits[name.split(' ')[0]] = worst;
    lines.push(`${name} chars: list prepared in ${prep.toFixed(0)} ms (once per change of the history), worst single keystroke ${worst.toFixed(1)} ms`);
    assert.ok(s.size === 5000);
  }
  console.log(`      (fuzzy, 5000 commands: ${lines.join(' | ')}; machine load ${os.loadavg().map((x) => x.toFixed(1)).join('/')})`);
  // generous ceilings (a busy machine is allowed to be several times slower than measured); the numbers above are what is reported
  assert.ok(limits.short < 100, `short: ${limits.short}`);
  assert.ok(limits.long < 400, `long: ${limits.long}`);
});

// ---- history list --------------------------------------------------------------------------------------------------------

test('history: commands of all blocks, newest first by start time', () => {
  const blocks = [{ cmd: 'a', startedAt: 10 }, { cmd: 'c', startedAt: 30 }, { cmd: 'b', startedAt: 20 }, { cmd: 'd', startedAt: 30 }];
  assert.deepEqual(commandsNewestFirst(blocks), ['d', 'c', 'b', 'a'], 'a tie: the later block first');
});

test('history: sources keep their priority, duplicates keep the first place, blanks and huge entries are dropped', () => {
  const out = dedupeHistory(['ls  ', 'git push', '', '   ', 'ls'], ['git push', 'make', 'x'.repeat(HISTORY_ENTRY_MAX + 1), 'ls', 'zzz']);
  assert.deepEqual(out, ['ls', 'git push', 'make', 'zzz']);
});

test('history: never more than HISTORY_MAX entries', () => {
  const many = Array.from({ length: HISTORY_MAX + 500 }, (_, i) => `cmd ${i}`);
  assert.equal(dedupeHistory(many).length, HISTORY_MAX);
});

// ---- suggestion -------------------------------------------------------------------------------------------------------------

const H = ['git status', 'git push origin main', 'git pull', 'ls -la', 'GIT_TRACE=1 git log', 'echo "a\nb"'];

test('ghost: the most recent entry that starts with the text; only the rest is offered', () => {
  assert.deepEqual(suggestFor('git p', H), { rest: 'ush origin main', from: 'git push origin main' });
  assert.deepEqual(suggestFor('git pul', H), { rest: 'l', from: 'git pull' });
  assert.equal(suggestFor('git p', ['git pull', 'git push']).from, 'git pull', 'the first (most recent) wins');
});

test('ghost: never the same text, never for empty or multi-line text', () => {
  assert.equal(suggestFor('git status', H), null, 'identical');
  assert.equal(suggestFor('', H), null);
  assert.equal(suggestFor('git\npu', H), null);
  assert.equal(suggestFor('ls -la', H), null);
  assert.equal(suggestFor('nothing like this', H), null);
});

test('ghost: case-sensitive first; failing that, ignoring case, keeping the owner\'s letters', () => {
  assert.equal(suggestFor('git', ['GIT_TRACE=1 git log', 'git status']).from, 'git status', 'exact case beats a more recent entry in another case');
  const s = suggestFor('GIT s', ['git status']);
  assert.deepEqual(s, { rest: 'tatus', from: 'git status' });
  assert.equal(`GIT s${s.rest}`, 'GIT status', 'the typed letters are not changed');
  assert.equal(suggestFor('git p', ['GIT PUSH']).rest, 'USH');
});

test('ghost: an entry with several lines is never offered (it cannot be shown on one line)', () => {
  assert.equal(suggestFor('echo "a', H), null);
  assert.equal(suggestFor('echo', ['echo "a\nb"', 'echo hi']).from, 'echo hi');
});

const ctx = (o = {}) => ({ value: 'git p', selectionStart: 5, selectionEnd: 5, composing: false, focused: true, busy: false, browsing: false, ...o });

test('ghost: only with the caret at the end, nothing selected, no IME composing, focused, nothing running, not walking the history', () => {
  assert.ok(ghostAllowed(ctx()));
  assert.equal(ghostFor(ctx(), H).from, 'git push origin main');
  for (const bad of [{ selectionStart: 2, selectionEnd: 2 }, { selectionStart: 0, selectionEnd: 5 }, { selectionStart: 3, selectionEnd: 5 }, { composing: true }, { focused: false }, { busy: true },
    { browsing: true }, { value: '', selectionStart: 0, selectionEnd: 0 }, { value: 'git\np', selectionStart: 5, selectionEnd: 5 }]) {
    assert.equal(ghostFor(ctx(bad), H), null, JSON.stringify(bad));
  }
});

test('keys: → and Tab accept only without any modifier', () => {
  const k = (key, o = {}) => ({ key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...o });
  assert.ok(isAcceptKey(k('ArrowRight')) && isAcceptKey(k('Tab')));
  for (const m of ['shiftKey', 'altKey', 'ctrlKey', 'metaKey']) { assert.ok(!isAcceptKey(k('ArrowRight', { [m]: true })), m); assert.ok(!isAcceptKey(k('Tab', { [m]: true })), m); }
  assert.ok(!isAcceptKey(k('ArrowLeft')) && !isAcceptKey(k('End')) && !isAcceptKey(k('Enter')));
});

test('Tab: a visible ghost has priority and only then; otherwise it passes on (the hook for completion)', () => {
  const g = suggestFor('git p', H);
  assert.equal(resolveTab(g), 'accept-ghost');
  assert.equal(resolveTab(null), 'pass');
  assert.equal(resolveRight(g), 'accept-ghost');
  assert.equal(resolveRight(null), 'native', '→ with no ghost is the normal cursor key');
});

// ---- $HISTFILE -------------------------------------------------------------------------------------------------------------

test('histfile zsh: extended format, newest first, duplicates collapse to the most recent, multi-line commands joined', () => {
  const f = [': 1700000001:0;ls', ': 1700000002:0;git status', ': 1700000003:0;for i in 1 2; do\\', '  echo $i\\', 'done', ': 1700000004:0;ls', ': 1700000005:12;make test'].join('\n');
  const r = parseHistfile(enc(f), 'zsh');
  assert.deepEqual(r.entries, ['make test', 'ls', 'for i in 1 2; do\n  echo $i\ndone', 'git status']);
  assert.equal(r.truncated, false);
});

test('histfile zsh: plain (non extended) lines work too, and CRLF is tolerated', () => {
  assert.deepEqual(parseHistfile(enc('ls\r\ngit pull\r\n\r\n'), 'zsh').entries, ['git pull', 'ls']);
});

test('histfile zsh: the metafied bytes are undone, so accents come out right', () => {
  // "é" is C3 A9 in UTF-8 (nothing special); a byte 0x83 is written by zsh as 0x83 followed by (0x83 ^ 32) = 0xA3
  const bytes = new Uint8Array([...enc(': 1:0;echo caf'), 0xc3, 0xa9, 0x0a, ...enc(': 2:0;echo '), 0xc3, 0x83, 0xa3, 0x0a]);
  assert.deepEqual(parseHistfile(bytes, 'zsh').entries, ['echo Ã', 'echo café'], 'C3 83 A3 -> C3 83 = "Ã"');
  assert.deepEqual([...unmetafy(new Uint8Array([0x61, 0x83, 0xa3, 0x62]))], [0x61, 0x83, 0x62]);
  assert.deepEqual([...unmetafy(new Uint8Array([0x61, 0x83]))], [0x61, 0x83], 'a lone marker at the end is kept');
});

test('histfile bash: one command per line; timestamp lines are skipped; blank lines too', () => {
  const r = parseHistfile(enc('#1700000000\nls -la\n#1700000001\ncd /tmp\n\nls -la\n'), 'bash');
  assert.deepEqual(r.entries, ['ls -la', 'cd /tmp']);
  assert.deepEqual(parseHistfile(enc('echo a\\\necho b'), 'bash').entries, ['echo b', 'echo a\\'], 'no continuation rule for bash');
});

test('histfile: a partial read (the end of a big file) drops its first, possibly cut, line; broken bytes never throw', () => {
  const r = parseHistfile(enc('t command that was cut\nls\ngit pull\n'), 'bash', true);
  assert.deepEqual(r.entries, ['git pull', 'ls']);
  assert.deepEqual(parseHistfile(enc('no newline at all'), 'bash', true).entries, []);
  assert.deepEqual(parseHistfile(new Uint8Array([0xff, 0xfe, 0x0a, 0x6c, 0x73]), 'bash').entries.length, 2);
  assert.deepEqual(parseHistfile(new Uint8Array(), 'zsh'), { entries: [], truncated: false });
});

test('histfile: limits: at most HISTORY_MAX entries (flagged), none longer than the entry limit', () => {
  const lines = Array.from({ length: HISTORY_MAX + 100 }, (_, i) => `command number ${i}`);
  lines.push('x'.repeat(HISTORY_ENTRY_MAX + 10));
  const r = parseHistfile(enc(lines.join('\n')), 'bash');
  assert.equal(r.entries.length, HISTORY_MAX);
  assert.equal(r.truncated, true);
  assert.ok(r.entries.every((e) => e.length <= HISTORY_ENTRY_MAX));
  assert.ok(HISTFILE_TAIL_BYTES >= 1024 * 1024);
});
