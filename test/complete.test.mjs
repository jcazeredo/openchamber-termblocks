import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  applyItem, commandItems, commonPrefix, emptyResult, escapeName, matchNames, MAX_ITEMS, parseSnapshot, pathItem, terminatorOf, validName, wordAt,
} from '../src/core/complete.ts';
import { createCompleter, decodeSnapshot } from '../src/service/complete.ts';
import { KIND_LABEL, typedLength } from '../src/panel/compui.ts';
import { createStreamParser } from '../src/service/stream.ts';

const H = '/home/u';
const at = (line, cursor = line.length) => wordAt(line, cursor, H);
// [from, text, role, quote] of the word under the caret
const brief = (line, cursor) => { const w = at(line, cursor); return w && [w.from, w.text, w.role, w.quote]; };

// ---- the word under the caret ---------------------------------------------------------------------------------------------------

test('wordAt: the first word, an argument, a path', () => {
  assert.deepEqual(brief('gi'), [0, 'gi', 'command', '']);
  assert.deepEqual(brief('git sta'), [4, 'sta', 'arg', '']);
  assert.deepEqual(brief('./scr'), [0, './scr', 'command', '']);
  assert.deepEqual(brief('  ls   fo'), [7, 'fo', 'arg', '']);
  assert.deepEqual(brief(''), [0, '', 'command', '']);
  assert.deepEqual(brief('ls '), [3, '', 'arg', '']);
});

test('wordAt: ~ and $HOME are expanded, nothing else is', () => {
  const w = at('cd ~/co');
  assert.deepEqual([w.text, w.dirText, w.dirEnd, w.pathy, w.unsafe], ['/home/u/co', '/home/u/', 2, true, false]);
  const h = at('cd ~');
  assert.deepEqual([h.home, h.pathy, h.text], [true, true, '/home/u']);
  assert.equal(at('echo $HOME').home, true);
  assert.equal(at('echo ${HOME}').home, true);
  assert.equal(at('echo "$HOME').home, true);
  assert.equal(at('echo $HOME/Do').text, '/home/u/Do');
  assert.equal(at('echo ${HOME}/Do').text, '/home/u/Do');
  assert.equal(at('echo a~/b').text, 'a~/b', 'a tilde that does not start the word is a plain character');
  assert.equal(at("echo '~/x").text, '~/x', 'and not expanded in quotes');
  assert.equal(at("echo '$HOME/x").text, '$HOME/x');
  assert.equal(at('echo "~/x').text, '~/x');
});

test('wordAt: ~user, $(...), backticks and any other $name are never completed', () => {
  for (const l of ['cd ~us', 'cd ~root/x', 'ls $FOO/x', 'ls ${FOO}/x', 'ls $HOM', 'ls "$FOO', 'ls `pwd`/x', 'ls `pw', 'ls "$(pwd)/x', 'ls $1', 'ls $?', 'ls ${HOMEX}/']) {
    assert.equal(at(l).unsafe, true, l);
  }
  assert.equal(at('ls $').unsafe, false, 'a lone $ is just a dollar sign');
  assert.equal(at('ls a$').text, 'a$');
});

test('wordAt: quotes, open or closed', () => {
  assert.deepEqual(brief('ls "My D'), [3, 'My D', 'arg', '"']);
  assert.deepEqual(brief("ls 'My D"), [3, 'My D', 'arg', "'"]);
  assert.deepEqual(brief('ls "My Dir"/su'), [3, 'My Dir/su', 'arg', '']);
  assert.deepEqual(brief('ls a"b c"d e'), [11, 'e', 'arg', '']);
  assert.deepEqual(brief('ls a"b c"d'), [3, 'ab cd', 'arg', '']);
  assert.deepEqual(brief('ls ""'), [3, '', 'arg', '']);
  assert.deepEqual(brief('ls "a\\"b'), [3, 'a"b', 'arg', '"']);
  assert.deepEqual(brief('ls "a\\nb'), [3, 'a\\nb', 'arg', '"'], 'inside double quotes only \\ $ ` " are escapes');
  assert.deepEqual(brief("ls 'a\\b"), [3, 'a\\b', 'arg', "'"]);
  assert.deepEqual(brief('ls "a; b'), [3, 'a; b', 'arg', '"'], 'separators inside a quote are text');
  assert.equal(at('ls "My Dir/su').nameQuote, '"');
  assert.equal(at('ls "My Dir"/su').nameQuote, '');
  assert.equal(at('ls "My D').nameQuote, '', 'no slash yet: the name starts at the word, where no quote was open');
});

test('wordAt: backslash escapes', () => {
  assert.deepEqual(brief('ls My\\ D'), [3, 'My D', 'arg', '']);
  assert.deepEqual(brief('ls My\\'), [3, 'My', 'arg', ''], 'a lone backslash at the caret waits for its character');
  assert.deepEqual(brief('ls a\\\\b'), [3, 'a\\b', 'arg', '']);
  assert.deepEqual(brief('ls a\\/b'), [3, 'a/b', 'arg', '']);
  assert.equal(at('ls a\\/b').dirEnd, 3, 'an escaped slash is still a slash of the path');
  assert.deepEqual(brief('ls \\~x'), [3, '~x', 'arg', ''], 'an escaped tilde is not expanded');
  assert.equal(at('ls \\$HOME').text, '$HOME');
  assert.deepEqual(brief('ls a\\\nb'), [3, 'ab', 'arg', ''], 'backslash-newline is a continuation');
});

test('wordAt: the caret in the middle of a line only looks at what is before it', () => {
  assert.deepEqual(brief('cd ~/co ; ls', 7), [3, '/home/u/co', 'arg', '']);
  const w = at('git status', 6);
  assert.deepEqual([w.from, w.to, w.text, w.raw], [4, 6, 'st', 'st']);
  const m = at('cd ~/code/pro', 10);
  assert.equal(m.raw, '~/code/');
  assert.equal(at('abc', 0).role, 'command');
  assert.equal(at('abc', 0).text, '');
  assert.equal(at('ls abc', 3).text, '', 'right after the space, before the word');
  assert.equal(at('ls abc', 99).text, 'abc', 'a caret past the end is the end');
});

test('wordAt: which words are command names', () => {
  assert.equal(at('echo hi; gi').role, 'command');
  assert.equal(at('a && gi').role, 'command');
  assert.equal(at('a || gi').role, 'command');
  assert.equal(at('a | gi').role, 'command');
  assert.equal(at('a & gi').role, 'command');
  assert.equal(at('(gi').role, 'command');
  assert.equal(at('echo $(gi').role, 'command');
  assert.equal(at('a\ngi').role, 'command', 'a new line starts a command');
  assert.equal(at('sudo gi').role, 'command');
  assert.equal(at('sudo -E gi').role, 'command');
  assert.equal(at('env FOO=1 gi').role, 'command');
  assert.equal(at('FOO=1 gi').role, 'command');
  assert.equal(at('time nice gi').role, 'command');
  assert.equal(at('command gi').role, 'command');
  assert.equal(at('xargs gi').role, 'command');
  assert.equal(at('if gi').role, 'command');
  assert.equal(at('git gi').role, 'arg');
  assert.equal(at('sudo git gi').role, 'arg');
  assert.equal(at('echo sudo gi').role, 'arg');
  assert.equal(at('echo "sudo" gi').role, 'arg');
  assert.equal(at('"sudo" gi').role, 'arg', 'a quoted word is not a keyword');
  assert.equal(at('a; b gi').role, 'arg');
});

test('wordAt: redirections', () => {
  assert.equal(at('echo hi > fo').role, 'redirect');
  assert.equal(at('echo hi >fo').role, 'redirect');
  assert.equal(at('echo hi >> fo').role, 'redirect');
  assert.equal(at('cat < fo').role, 'redirect');
  assert.equal(at('cmd 2> fo').role, 'redirect');
  assert.equal(at('cmd 2>fo').role, 'redirect');
  assert.equal(at('cmd &> fo').role, 'redirect');
  assert.equal(at('cmd >& fo').role, 'redirect');
  assert.equal(at('cmd 2>&1 fo').role, 'arg', 'after the target the line goes on');
  assert.equal(at('echo hi >fo gi').role, 'arg', 'a redirection does not change the command position');
  assert.equal(at('> fo').role, 'redirect');
  assert.equal(at('>fo gi').role, 'command', 'with only a redirection so far, the next word is still the command');
  assert.equal(at('cmd foo>ba').role, 'redirect');
  assert.equal(at('cmd foo>ba').text, 'ba');
  assert.deepEqual(brief('cmd 2>/dev/nu'), [6, '/dev/nu', 'redirect', '']);
  assert.equal(at('cmd 2>/dev/nu').dirText, '/dev/');
});

test('wordAt: comments', () => {
  assert.equal(at('ls # fo'), null);
  assert.equal(at('# gi'), null);
  assert.equal(at('ls #'), null);
  assert.equal(at('ls a#b').text, 'a#b', 'a # inside a word is not a comment');
  assert.equal(at('ls # c\ngi').role, 'command', 'a comment ends with its line');
  assert.equal(at("ls '#x").text, '#x');
});

test('wordAt: unicode, emoji, spaces', () => {
  assert.deepEqual(brief('cd ~/Aéro'), [3, '/home/u/Aéro', 'arg', '']);
  assert.deepEqual(brief('ls 日本語/ひら'), [3, '日本語/ひら', 'arg', '']);
  const w = at('ls 😀/😂x');
  assert.deepEqual([w.text, w.dirText, w.dirEnd], ['😀/😂x', '😀/', 3], 'the slash offset counts UTF-16 units (the emoji is 2)');
  assert.deepEqual(brief('ls a\t\tb'), [6, 'b', 'arg', '']);
  assert.equal(at('ls a\r').text, 'a\r');
});

test('wordAt: never throws, whatever the line (random bytes, odd characters)', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const alphabet = ['a', 'b', ' ', '\t', '\n', '"', "'", '\\', '$', '`', '(', ')', '{', '}', '~', '/', '>', '<', '&', '|', ';', '#', '=', '😀', '\ud83d', 'é', 'HOME', '$HOME', '${HOME}', '$(', '2>'];
  for (let n = 0; n < 4000; n++) {
    let l = '';
    const len = Math.floor(rnd() * 24);
    for (let i = 0; i < len; i++) l += alphabet[Math.floor(rnd() * alphabet.length)];
    const c = Math.floor(rnd() * (l.length + 1));
    const w = at(l, c);
    if (w) {
      assert.ok(w.from >= 0 && w.from <= w.to && w.to === c, JSON.stringify([l, c, w.from, w.to]));
      assert.equal(w.raw, l.slice(w.from, w.to));
      assert.ok(w.dirEnd === -1 || (w.dirEnd >= 1 && w.dirEnd <= w.raw.length), JSON.stringify([l, c]));
      assert.ok(w.dirText === '' || w.text.startsWith(w.dirText));
    }
  }
});

// ---- writing names back ---------------------------------------------------------------------------------------------------------

test('escapeName: what the shell reads back is the name, in every quoting state', () => {
  assert.equal(escapeName('plain-name_1.txt', ''), 'plain-name_1.txt');
  assert.equal(escapeName('My Dir', ''), 'My\\ Dir');
  assert.equal(escapeName("it's (1).txt", ''), "it\\'s\\ \\(1\\).txt");
  assert.equal(escapeName('a$b`c"d\\e', ''), 'a\\$b\\`c\\"d\\\\e');
  assert.equal(escapeName('~x', ''), '\\~x');
  assert.equal(escapeName('#x', ''), '\\#x');
  assert.equal(escapeName('=x', ''), '\\=x');
  assert.equal(escapeName('Aéro 日本 😀', ''), 'Aéro\\ 日本\\ 😀', 'letters, digits and symbols (emoji) of every script stay as they are');
  assert.equal(escapeName("it's", "'"), "it'\\''s");
  assert.equal(escapeName('My Dir', "'"), 'My Dir');
  assert.equal(escapeName('a"b$c`d\\e f', '"'), 'a\\"b\\$c\\`d\\\\e f');
  // round trip through the tokenizer
  for (const name of ['My Dir', "it's (1)", 'a$b', 'x"y', 'é ü', '~t', '#h', 'a\\b', 'tab\tname', '*.txt', 'a;b&c|d', 'b{1,2}', '😀 x']) {
    for (const q of ['', "'", '"']) {
      const line = `ls ${q}${escapeName(name, q)}`;
      const w = at(line);
      assert.equal(w.text, name, `${JSON.stringify(line)}`);
      assert.equal(w.unsafe, false, line);
    }
  }
});

test('commonPrefix: never ends in the middle of an escape, an emoji or a quote sequence', () => {
  assert.equal(commonPrefix(['abc', 'abd']), 'ab');
  assert.equal(commonPrefix(['abc']), 'abc');
  assert.equal(commonPrefix([]), '');
  assert.equal(commonPrefix(['x', 'y']), '');
  assert.equal(commonPrefix(['My\\ A', 'My\\ B']), 'My\\ ');
  assert.equal(commonPrefix(['a\\ b', 'a\\!c']), 'a', 'a backslash whose character is not shared is cut');
  assert.equal(commonPrefix(['a\\\\b', 'a\\\\c']), 'a\\\\', 'a pair of backslashes is a whole escape');
  assert.equal(commonPrefix(['a😀', 'a😂']), 'a', 'half of an emoji');
  assert.equal(commonPrefix(["x'\\''a", "x'\\''b"], "'"), "x'\\''");
  assert.equal(commonPrefix(["x'\\''a", "x'b"], "'"), 'x', 'the quote sequence is cut as a whole');
  assert.equal(commonPrefix(["'My D/it'\\''s"], "'", 7), "'My D/it'\\''s", 'what was typed (the opening quote) is never cut');
});

test('applyItem: folders end with /, files and commands with a space, a quote is closed, an existing space is reused', () => {
  const dir = { text: '~/code/', kind: 'dir' };
  assert.deepEqual(applyItem('cd ~/co', 3, 7, dir, ''), { line: 'cd ~/code/', caret: 10 });
  const file = { text: 'a\\ b.txt', kind: 'file' };
  assert.deepEqual(applyItem('cat a', 4, 5, file, ''), { line: 'cat a\\ b.txt ', caret: 13 });
  assert.deepEqual(applyItem('cat "My Dir/a', 4, 13, { text: '"My Dir/a b.txt', kind: 'file' }, '"'), { line: 'cat "My Dir/a b.txt" ', caret: 21 });
  assert.deepEqual(applyItem('g x', 0, 1, { text: 'git', kind: 'cmd' }, ''), { line: 'git x', caret: 3 }, 'the space after the caret is reused');
  assert.deepEqual(applyItem('gi\nls', 0, 2, { text: 'git', kind: 'cmd' }, ''), { line: 'git\nls', caret: 3 }, 'a newline counts as the separator already there');
  assert.equal(terminatorOf('dir', "'"), '');
  assert.equal(terminatorOf('alias', ''), ' ');
});

// ---- candidates (pure) ----------------------------------------------------------------------------------------------------------

test('matchNames: prefix, hidden files only on request, ".." offered, invalid names dropped, stable order', () => {
  const names = ['b', 'B', 'a', '.hidden', '.git', 'ab', 'bad\nname', 'bad\x00', 'x\ufffdy', 'Ábc'];
  assert.deepEqual(matchNames('', names), ['a', 'ab', 'B', 'b', 'Ábc']);
  assert.deepEqual(matchNames('.', names), ['..', '.git', '.hidden']);
  assert.deepEqual(matchNames('..', names), ['..']);
  assert.deepEqual(matchNames('.g', names), ['.git']);
  assert.deepEqual(matchNames('a', names), ['a', 'ab']);
  assert.deepEqual(matchNames('b', names), ['B', 'b'] .filter((n) => n.startsWith('b')), 'prefixes are case sensitive');
  assert.deepEqual(matchNames('B', [...names].reverse()), ['B']);
  assert.deepEqual(matchNames('', ['b', 'B', 'a']), matchNames('', ['a', 'B', 'b']), 'same letters in a different case: the order does not depend on the input order');
  assert.equal(validName('ok'), true);
  assert.equal(validName(''), false);
  assert.equal(validName('x'.repeat(2000)), false);
});

test('pathItem: keeps what was typed before the name, escapes the name, ends folders with /', () => {
  const w = at('ls ~/My\\ Dir/i');
  assert.deepEqual(pathItem(w, "it's.txt", false), { text: "~/My\\ Dir/it\\'s.txt", kind: 'file', display: "it's.txt" });
  assert.deepEqual(pathItem(w, 'in dir', true), { text: '~/My\\ Dir/in\\ dir/', kind: 'dir', display: 'in dir/' });
  const q = at('ls "My Dir/i');
  assert.equal(pathItem(q, 'a"b', false).text, '"My Dir/a\\"b', 'inside an open quote it is escaped for that quote');
});

test('commandItems: aliases, then functions, then builtins, then programs; a name once; sorted; capped', () => {
  const g = { aliases: ['gs', 'git'], funcs: ['gcd', 'git'], builtins: ['getopts', 'git'], path: ['git', 'gitk', 'gzip', 'ls'] };
  const r = commandItems('g', g);
  assert.deepEqual(r.items.map((i) => `${i.kind}:${i.text}`), ['func:gcd', 'builtin:getopts', 'alias:git', 'cmd:gitk', 'alias:gs', 'cmd:gzip']);
  assert.equal(r.truncated, false);
  const many = commandItems('p', { aliases: [], funcs: [], builtins: [], path: Array.from({ length: 500 }, (_, i) => `p${String(i).padStart(4, '0')}`) });
  assert.equal(many.items.length, MAX_ITEMS);
  assert.equal(many.truncated, true);
});

test('parseSnapshot: sections, safe names only, private names dropped, PATH absolute and without duplicates', () => {
  const s = parseSnapshot('[p]\n/usr/bin:/bin::rel/dir:/usr/bin:/opt/x\n[a]\nll\nbad name\nwe$ird\n_x\nok-1\n[b]\ncd\n_hidden\n+x\n:\n[f]\nmyfn\n_private\n+p\n__oc_snap\n');
  assert.deepEqual(s.path, ['/usr/bin', '/bin', '/opt/x']);
  assert.deepEqual(s.aliases, ['ll', '_x', 'ok-1'], 'an alias is the user\'s own: kept even with an underscore');
  assert.deepEqual(s.builtins, ['cd', ':']);
  assert.deepEqual(s.funcs, ['myfn']);
  assert.deepEqual(parseSnapshot('').aliases, []);
  assert.deepEqual(parseSnapshot('junk without sections\n[a]\nx').aliases, ['x']);
  const big = parseSnapshot(`[a]\n${Array.from({ length: 9000 }, (_, i) => `a${i}`).join('\n')}`);
  assert.equal(big.aliases.length, 5000);
  assert.equal(parseSnapshot(`[f]\n${'x'.repeat(300)}\n`).funcs.length, 0, 'absurdly long names are dropped');
});

test('decodeSnapshot: base64 of the text; anything else is refused', () => {
  const text = '[p]\n/usr/bin\n[a]\nll\n';
  assert.deepEqual(decodeSnapshot(Buffer.from(text).toString('base64'))?.aliases, ['ll']);
  assert.equal(decodeSnapshot('not base64!'), null);
  assert.equal(decodeSnapshot('A'.repeat(200_001)), null);
  assert.deepEqual(decodeSnapshot('')?.path, []);
});

// ---- the stream: the snapshot never shows ---------------------------------------------------------------------------------------

const feedAll = (chunks) => {
  const ev = [];
  const feed = createStreamParser({
    output: (t) => ev.push(['out', t]), cmdStart: () => ev.push(['C']), cmdEnd: (c, d) => ev.push(['D', c, d]), fullscreen: () => {},
    snapshot: (b) => ev.push(['snap', b.length, b.slice(0, 8)]),
  });
  for (const c of chunks) feed(c);
  return ev;
};

test('stream: OSC 133;X is taken out of the output and handed over, also when split, huge, or after D', () => {
  const b64 = Buffer.from('[p]\n/usr/bin\n[a]\nll\n').toString('base64');
  assert.deepEqual(feedAll([`\x1b]133;C\x07out\x1b]133;D;0;/tmp\x07\x1b]133;X;${b64}\x07PROMPT`]), [
    ['C'], ['out', 'out'], ['D', 0, '/tmp'], ['snap', b64.length, b64.slice(0, 8)], ['out', 'PROMPT'],
  ]);
  // split at every position
  for (let i = 1; i < 30; i++) {
    const whole = `a\x1b]133;X;${b64}\x07b`;
    const ev = feedAll([whole.slice(0, i), whole.slice(i)]);
    assert.equal(ev.filter((e) => e[0] === 'out').map((e) => e[1]).join(''), 'ab', `split at ${i}`);
    assert.equal(ev.filter((e) => e[0] === 'snap').length, 1, `split at ${i}`);
  }
  // 160 000 characters (what the shell may send at most), in 4 KB pieces, ended by ESC \
  const huge = 'A'.repeat(160_000);
  const whole = `x\x1b]133;X;${huge}\x1b\\y`;
  const pieces = []; for (let i = 0; i < whole.length; i += 4096) pieces.push(whole.slice(i, i + 4096));
  const ev = feedAll(pieces);
  assert.deepEqual(ev.filter((e) => e[0] === 'snap').map((e) => e[1]), [160_000]);
  assert.equal(ev.filter((e) => e[0] === 'out').map((e) => e[1]).join(''), 'xy', 'not one character of it reaches the output');
  // too long to be ours: dropped as junk, never delivered
  const junk = `\x1b]133;X;${'A'.repeat(250_000)}\x07z`;
  const ev2 = feedAll([junk.slice(0, 100_000), junk.slice(100_000)]);
  assert.equal(ev2.filter((e) => e[0] === 'snap').length, 0);
  // other OSC still limited to 4 KB while held
  assert.equal(feedAll([`\x1b]0;${'t'.repeat(5000)}`, 'abc\x07']).filter((e) => e[0] === 'snap').length, 0);
});

// ---- the service: folders -------------------------------------------------------------------------------------------------------

const tmp = () => mkdtempSync(join(tmpdir(), 'termblocks-complete-test-'));
const mk = (dir, ...names) => { for (const n of names) { const p = join(dir, n); if (n.endsWith('/')) mkdirSync(p, { recursive: true }); else { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, ''); } } };
const SNAP = { aliases: ['gs', 'll'], funcs: ['gcd'], builtins: ['cd', 'echo'], path: [] };
const ask = async (home, cwd, line, opts = {}, snapshot = SNAP, envPath = '') => createCompleter(opts).complete(line, line.length, { cwd, home, snapshot, envPath });
const texts = (r) => r.items.map((i) => i.text);

test('complete: acceptance, `cd ~/co`, `./scr` and `gi`', async () => {
  const home = tmp();
  mk(home, 'code/proj/', 'Documents/', 'work/scripts/', 'work/scr.txt', 'work/notes.md');
  const bin = join(home, 'bin');
  mk(bin, 'git', 'gitk', 'gzip', 'notexec');
  for (const n of ['git', 'gitk', 'gzip']) chmodSync(join(bin, n), 0o755);
  const r1 = await ask(home, home, 'cd ~/co');
  assert.deepEqual([texts(r1), r1.items[0].kind, r1.replaceFrom, r1.replaceTo, r1.common, r1.partial], [['~/code/'], 'dir', 3, 7, '~/code/', false]);
  const r2 = await ask(home, join(home, 'work'), './scr');
  assert.deepEqual([texts(r2), r2.items[0].kind, r2.common], [['./scripts/'], 'dir', './scripts/'], 'scr.txt is not a program: not offered after ./');
  const r3 = await ask(home, home, 'gi', {}, SNAP, bin);
  assert.deepEqual(texts(r3), ['git', 'gitk']);
  assert.equal(r3.common, 'git');
  assert.deepEqual(r3.items.map((i) => i.kind), ['cmd', 'cmd']);
  const r4 = await ask(home, home, 'g', {}, SNAP, bin);
  assert.deepEqual(r4.items.map((i) => `${i.kind}:${i.text}`), ['func:gcd', 'cmd:git', 'cmd:gitk', 'alias:gs', 'cmd:gzip']);
  assert.equal((await ask(home, home, 'no-such-cmd', {}, SNAP, bin)).items.length, 0);
  assert.equal((await ask(home, home, 'ls ', {})).items.length, 4, 'an empty argument lists the folder (no hidden ones)');
});

test('complete: no completion for an empty line or inside a comment; unsafe words give nothing', async () => {
  const home = tmp();
  mk(home, 'a/');
  for (const l of ['', '   ', 'ls # a', 'ls $FOO/', 'ls `x`/', 'ls ~root/', 'ls $(pwd)/']) {
    const r = await ask(home, home, l);
    assert.deepEqual([r.items.length, r.partial], [0, false], JSON.stringify(l));
    assert.equal(r.replaceFrom, l.length);
  }
});

test('complete: ~, ./, ../, absolute, $HOME, `~` alone', async () => {
  const home = tmp();
  mk(home, 'code/a/', 'code/b/', 'Documents/', 'x.txt');
  const sub = join(home, 'code');
  assert.deepEqual(texts(await ask(home, sub, 'ls ./')), ['./a/', './b/']);
  assert.deepEqual(texts(await ask(home, sub, 'ls ../Doc')), ['../Documents/']);
  assert.deepEqual(texts(await ask(home, sub, 'ls ..')), ['../'], '`..` becomes `../`');
  assert.deepEqual(texts(await ask(home, sub, `ls ${home}/Doc`)), [`${home}/Documents/`]);
  assert.deepEqual(texts(await ask(home, sub, 'ls $HOME/Doc')), ['$HOME/Documents/'], 'what was typed ($HOME) is kept');
  assert.deepEqual(texts(await ask(home, sub, 'ls ${HOME}/Doc')), ['${HOME}/Documents/']);
  assert.deepEqual(texts(await ask(home, sub, 'ls ~/Doc')), ['~/Documents/']);
  assert.deepEqual(texts(await ask(home, sub, 'cd ~')), ['~/']);
  assert.deepEqual(texts(await ask(home, sub, 'cd $HOME')), ['$HOME/']);
  assert.deepEqual(texts(await ask(home, sub, 'cd ~/')), ['~/code/', '~/Documents/', '~/x.txt'].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1)));
  assert.deepEqual(texts(await ask(home, sub, 'cat a/../../x')), ['a/../../x.txt'], '.. is followed on the way (a/ exists here, so a/../.. is the home)');
});

test('complete: names with spaces, quotes, unicode and shell characters are escaped for the way the word was started', async () => {
  const home = tmp();
  mk(home, 'My Dir/inside.txt', "My Dir/it's.txt", 'Aéro/', '日本語/', 'a$b/', 'x"y/', 'tilde/~t', 'My Dir/sub dir/');
  assert.deepEqual(texts(await ask(home, home, 'ls My')), ['My\\ Dir/']);
  assert.deepEqual(texts(await ask(home, home, 'ls My\\ D')), ['My\\ Dir/']);
  assert.deepEqual(texts(await ask(home, home, 'ls "My D')), ['My\\ Dir/'], 'an open quote in the name part is replaced by an escaped name');
  assert.deepEqual(texts(await ask(home, home, 'ls "My Dir/i')), ['"My Dir/inside.txt', '"My Dir/it\'s.txt'], 'a quote opened before the last slash stays open');
  const r = await ask(home, home, 'ls "My Dir/i');
  assert.equal(r.closing, '"');
  assert.equal(r.common, '"My Dir/i');
  assert.deepEqual(texts(await ask(home, home, "ls 'My Dir/it")), ["'My Dir/it'\\''s.txt"]);
  assert.deepEqual(texts(await ask(home, home, 'ls My\\ Dir/s')), ['My\\ Dir/sub\\ dir/']);
  assert.deepEqual(texts(await ask(home, home, 'ls "My Dir"/s')), ['"My Dir"/sub\\ dir/']);
  assert.deepEqual(texts(await ask(home, home, 'ls ~/A')), ['~/Aéro/']);
  assert.deepEqual(texts(await ask(home, home, 'ls 日')), ['日本語/']);
  assert.deepEqual(texts(await ask(home, home, 'ls a')), ['a\\$b/']);
  assert.deepEqual(texts(await ask(home, home, 'ls x')), ['x\\"y/']);
  assert.deepEqual(texts(await ask(home, home, 'ls tilde/')), ['tilde/\\~t'], 'a name starting with ~ is escaped');
  // what every candidate would be read back as
  for (const line of ['ls My', 'ls ', 'ls "My Dir/', 'ls ~/']) {
    for (const it of (await ask(home, home, line)).items) assert.equal(wordAt(`ls ${it.text}`, 3 + it.text.length, home).unsafe, false, it.text);
  }
});

test('complete: hidden files only when the typed name starts with a dot', async () => {
  const home = tmp();
  mk(home, '.config/', '.zshrc', 'visible/', 'v2');
  assert.deepEqual(texts(await ask(home, home, 'ls ')), ['v2', 'visible/']);
  assert.deepEqual(texts(await ask(home, home, 'ls .')), ['../', '.config/', '.zshrc']);
  assert.deepEqual(texts(await ask(home, home, 'ls .c')), ['.config/']);
  assert.deepEqual(texts(await ask(home, home, 'ls ~/.z')), ['~/.zshrc']);
  assert.deepEqual(texts(await ask(home, home, 'ls ~/')), ['~/v2', '~/visible/']);
});

test('complete: a symlink to a folder is a folder, a broken or file link is a file; ordering is alphabetical and stable', async () => {
  const home = tmp();
  mk(home, 'real/', 'file.txt', 'Zed', 'alpha');
  symlinkSync(join(home, 'real'), join(home, 'link-dir'));
  symlinkSync(join(home, 'file.txt'), join(home, 'link-file'));
  symlinkSync(join(home, 'gone'), join(home, 'link-broken'));
  const r = await ask(home, home, 'ls l');
  assert.deepEqual(r.items.map((i) => `${i.kind}:${i.text}`), ['file:link-broken', 'dir:link-dir/', 'file:link-file']);
  assert.deepEqual(texts(await ask(home, home, 'ls ')), texts(await ask(home, home, 'ls ')));
  assert.deepEqual(texts(await ask(home, home, 'ls ')), ['alpha', 'file.txt', 'link-broken', 'link-dir/', 'link-file', 'real/', 'Zed']);
  assert.deepEqual(texts(await ask(home, home, 'ls link-dir/')), [], 'an empty folder');
  mk(join(home, 'real'), 'inside');
  assert.deepEqual(texts(await ask(home, home, 'ls link-dir/')), ['link-dir/inside'], 'listed through the link');
  assert.deepEqual(texts(await ask(home, home, './link-d')), ['./link-dir/'], 'and a link to a folder is offered after ./');
});

test('complete: a folder without permission, a missing folder, a file where a folder should be: an empty answer, not an error', async () => {
  if (process.getuid?.() === 0) return; // root reads everything
  const home = tmp();
  mk(home, 'locked/inside', 'plain.txt');
  chmodSync(join(home, 'locked'), 0o000);
  try {
    for (const l of ['ls locked/', 'ls locked/i', 'ls nope/', 'ls nope/x/y', 'ls plain.txt/', 'ls /nonexistent-dir-xyz/a']) {
      const r = await ask(home, home, l);
      assert.deepEqual([r.items.length, r.partial, r.common], [0, false, ''], l);
    }
    assert.deepEqual(texts(await ask(home, home, 'ls l')), ['locked/'], 'the locked folder itself is still listed in its parent');
  } finally { chmodSync(join(home, 'locked'), 0o755); }
});

test('complete: a giant folder is read up to a limit, answers at most 200 and says it is partial', async () => {
  const home = tmp();
  const big = join(home, 'big');
  mkdirSync(big);
  for (let i = 0; i < 1200; i++) writeFileSync(join(big, `f${String(i).padStart(5, '0')}`), '');
  const r = await ask(home, home, 'ls big/f', { maxRead: 700 });
  assert.equal(r.items.length, MAX_ITEMS);
  assert.equal(r.partial, true, 'more matches than shown');
  assert.equal(r.items[0].text, 'big/f00000');
  assert.equal(r.common, 'big/f00');
  const all = await ask(home, home, 'ls big/f12', { maxRead: 700 });
  assert.equal(all.items.length, 0, 'entries past the read limit are not looked at');
  assert.equal(all.partial, true, 'and the answer says so');
  const small = await ask(home, home, 'ls big/f0001');
  assert.deepEqual([small.items.length, small.partial], [10, false]);
});

test('complete: 25 000 entries in one folder: the real limit (20 000 read) and the answer stays quick', async () => {
  const home = tmp();
  const big = join(home, 'huge');
  mkdirSync(big);
  for (let i = 0; i < 25_000; i++) writeFileSync(join(big, `e${i}`), '');
  const t0 = Date.now();
  const r = await ask(home, home, 'ls huge/e');
  assert.equal(r.items.length, MAX_ITEMS);
  assert.equal(r.partial, true);
  assert.ok(Date.now() - t0 < 2500, `took ${Date.now() - t0} ms`);
});

test('complete: the time budget: a folder that never answers gives what is known, partial, within the budget', async () => {
  const home = tmp();
  mk(home, 'ok/');
  const hang = new Promise(() => {});
  const fs = { readdir: (p) => (p.includes('slow') ? hang : Promise.resolve([{ name: 'ok', dir: true, link: false }])), stat: () => hang };
  const c = createCompleter({ fs, budgetMs: 120 });
  const t0 = Date.now();
  const r = await c.complete('ls slow/x', 9, { cwd: home, home, snapshot: SNAP, envPath: '' });
  const ms = Date.now() - t0;
  assert.deepEqual([r.items.length, r.partial], [0, true]);
  assert.ok(ms >= 100 && ms < 600, `${ms} ms`);
  // after two stuck folders nothing new is started (the thread pool is protected): answered at once, partial
  await c.complete('ls slow2/x', 10, { cwd: home, home, snapshot: SNAP, envPath: '' });
  const t1 = Date.now();
  const again = await c.complete('ls fine/o', 9, { cwd: home, home, snapshot: SNAP, envPath: '' });
  assert.ok(Date.now() - t1 < 60, 'refused without waiting');
  assert.deepEqual([again.items.length, again.partial], [0, true]);
  // a slow stat: the folder is known, the answer comes without the unknown ones
  const fs2 = { readdir: async () => [{ name: 'a', dir: false, link: true }, { name: 'b', dir: true, link: false }], stat: () => hang };
  const r2 = await createCompleter({ fs: fs2, budgetMs: 100 }).complete('ls ', 3, { cwd: home, home, snapshot: SNAP, envPath: '' });
  assert.deepEqual(r2.items.map((i) => `${i.kind}:${i.text}`), ['file:a', 'dir:b/'], 'a link whose type could not be learned in time is offered as a file');
  assert.equal(r2.partial, true);
});

test('complete: the folder listing is cached for a few seconds (and only then)', async () => {
  let reads = 0;
  const fs = { readdir: async () => { reads++; return [{ name: 'abc', dir: false, link: false }]; }, stat: async () => null };
  const home = tmp();
  const c = createCompleter({ fs, ttlMs: 150 });
  const env = { cwd: home, home, snapshot: SNAP, envPath: '' };
  await c.complete('ls a', 4, env); await c.complete('ls ab', 5, env);
  assert.equal(reads, 1);
  await new Promise((r) => setTimeout(r, 200));
  await c.complete('ls a', 4, env);
  assert.equal(reads, 2);
});

test('complete: command names: PATH folders in order, only executable regular files, the first folder with a name decides, unsafe names skipped', async () => {
  const home = tmp();
  const a = join(home, 'binA');
  const b = join(home, 'binB');
  mk(a, 'tool', 'tool-nox', 'subdir/', 'we ird');
  mk(b, 'tool', 'tool2', 'tooling.d/');
  for (const [d, n] of [[a, 'tool'], [a, 'we ird'], [b, 'tool'], [b, 'tool2']]) chmodSync(join(d, n), 0o755);
  const r = await ask(home, home, 'too', {}, { aliases: ['toolbox'], funcs: [], builtins: [], path: [a, b, 'relative/dir', a] });
  assert.deepEqual(r.items.map((i) => `${i.kind}:${i.text}`), ['cmd:tool', 'cmd:tool2', 'alias:toolbox']);
  assert.equal((await ask(home, home, 'we', {}, { ...SNAP, path: [a] })).items.length, 0, 'a name with a space is not offered as a command');
  // without a snapshot yet (the shell has not announced one): the PATH of the environment, no aliases
  const r2 = await ask(home, home, 'too', {}, null, `${a}:${b}`);
  assert.deepEqual(texts(r2), ['tool', 'tool2']);
  // the shell's own names win over the same name in PATH
  const r3 = await ask(home, home, 'tool', {}, { aliases: ['tool'], funcs: [], builtins: [], path: [a] });
  assert.deepEqual(r3.items.map((i) => `${i.kind}:${i.text}`), ['alias:tool']);
});

test('complete: after sudo/env/; the command names come again; after a command it is a path', async () => {
  const home = tmp();
  const bin = join(home, 'bin');
  mk(bin, 'gitx');
  chmodSync(join(bin, 'gitx'), 0o755);
  mk(home, 'gi-notes');
  const snap = { ...SNAP, path: [bin] };
  assert.deepEqual(texts(await ask(home, home, 'sudo gi', {}, snap)), ['gitx']);
  assert.deepEqual(texts(await ask(home, home, 'echo 1; gi', {}, snap)), ['gitx']);
  assert.deepEqual(texts(await ask(home, home, 'ls && gi', {}, snap)), ['gitx']);
  assert.deepEqual(texts(await ask(home, home, 'ls gi', {}, snap)), ['gi-notes'], 'an argument is a path');
  assert.deepEqual(texts(await ask(home, home, 'echo > gi', {}, snap)), ['gi-notes'], 'and so is a redirection target');
});

test('complete: the caret in the middle replaces up to the caret only; multiline completes the word under the caret', async () => {
  const home = tmp();
  mk(home, 'code/');
  const line = 'cd ~/co && ls';
  const r = await createCompleter().complete(line, 7, { cwd: home, home, snapshot: SNAP, envPath: '' });
  assert.deepEqual([r.replaceFrom, r.replaceTo, texts(r)], [3, 7, ['~/code/']]);
  const ml = 'echo one\ncd ~/co\necho two';
  const r2 = await createCompleter().complete(ml, 'echo one\ncd ~/co'.length, { cwd: home, home, snapshot: SNAP, envPath: '' });
  assert.deepEqual([r2.replaceFrom, r2.replaceTo, texts(r2)], [12, 16, ['~/code/']]);
});

test('complete: the cwd of the session is where relative names are looked up (a removed cwd is the caller\'s business: nothing found, no error)', async () => {
  const home = tmp();
  mk(home, 'here/inside/');
  assert.deepEqual(texts(await ask(home, join(home, 'here'), 'ls ins')), ['inside/']);
  const gone = join(home, 'removed');
  const r = await ask(home, gone, 'ls x');
  assert.deepEqual([r.items.length, r.partial], [0, false]);
  assert.deepEqual(texts(await ask(home, gone, 'ls ~/he')), ['~/here/'], 'absolute and ~ paths still work');
});

// ---- real FIFOs and devices among the files: only stat, never open -----------------------------------------------------------------

const hasMkfifo = (() => { try { execFileSync('mkfifo', ['--help'], { stdio: 'ignore' }); return true; } catch (e) { return e.code !== 'ENOENT'; } })();
const probeComplete = (dir, line) => {
  const r = spawnSync(process.execPath, [new URL('./fixtures/fifo-probe.mjs', import.meta.url).pathname, 'complete', dir, line], { timeout: 8000, encoding: 'utf8' });
  assert.equal(r.error?.code, undefined, `completion BLOCKED on a FIFO (killed after 8 s): ${r.error}`);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('complete: a FIFO, a socket-like name and a device among the files are listed by name, never opened (no blocking)', { skip: !hasMkfifo }, () => {
  const dir = tmp();
  execFileSync('mkfifo', [join(dir, 'pipe-a')]);
  execFileSync('mkfifo', [join(dir, 'pipe-b')]);
  mk(dir, 'plain', 'pipeline.txt');
  symlinkSync('/dev/zero', join(dir, 'pipe-zero')); // a link to a device
  symlinkSync(join(dir, 'pipe-a'), join(dir, 'pipe-link')); // a link to a FIFO
  const r = probeComplete(dir, 'cat pi');
  assert.deepEqual(r.items.map((i) => i[0]), ['pipe-a', 'pipe-b', 'pipe-link', 'pipe-zero', 'pipeline.txt']);
  assert.ok(r.items.every((i) => i[1] === 'file'));
  assert.ok(r.ms < 2000, `${r.ms} ms`);
  // as a program (./pi): none of them is a regular executable file
  assert.deepEqual(probeComplete(dir, './pi').items, []);
});

test('complete: the service code lists and asks about names but never opens a path (static audit of service/complete.ts)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/service/complete.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  for (const bad of ['readFile', 'writeFile', 'appendFile', 'createReadStream', 'createWriteStream', 'openSync', 'opendir', 'readlink', 'child_process', 'spawn', 'eval(']) assert.ok(!src.includes(bad), `uses ${bad}`);
  assert.ok(!/\bopen\(/.test(src), 'calls open()');
  assert.ok(/from 'node:fs\/promises'/.test(src) && /\breaddir\b/.test(src) && /\bstat\b/.test(src));
  assert.deepEqual(emptyResult(3), { items: [], replaceFrom: 3, replaceTo: 3, common: '', closing: '', partial: false });
});

test('menu: how much of a candidate is "what was typed" (to bold it), and every kind has a label', () => {
  assert.equal(typedLength('~/co', 'code/'), 2);
  assert.equal(typedLength('My\\ Fo', 'My Folder/'), 5, 'backslashes are not counted');
  assert.equal(typedLength('"My Dir/su', 'sub/'), 2);
  assert.equal(typedLength('x', 'abc'), 0, 'nothing matches: nothing bold');
  assert.equal(typedLength('', 'abc'), 0);
  assert.equal(typedLength("'My Fo", 'My Folder/'), 5);
  assert.deepEqual(Object.keys(KIND_LABEL).sort(), ['alias', 'builtin', 'cmd', 'dir', 'file', 'func']);
});
