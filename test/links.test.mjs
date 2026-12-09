import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AnsiView } from '../src/core/ansi.ts';
import { findLinks, MAX_LINKS_PER_BLOCK, MAX_LINKS_PER_LINE, MAX_URL, pathText, safeHttpUrl } from '../src/core/links.ts';

const urls = (t) => findLinks(t).filter((l) => l.kind === 'url').map((l) => l.url);
const paths = (t) => findLinks(t).filter((l) => l.kind === 'path').map(pathText);
const all = (t) => findLinks(t).map((l) => (l.kind === 'url' ? l.url : pathText(l)));

// ---- URLs -----------------------------------------------------------------------------------------------------------------------

test('urls: plain, with query, fragment, port, user, ipv6, upper case scheme', () => {
  assert.deepEqual(urls('open https://example.com/a/b?x=1&y=2#frag now'), ['https://example.com/a/b?x=1&y=2#frag']);
  assert.deepEqual(urls('http://localhost:3000'), ['http://localhost:3000']);
  assert.deepEqual(urls('HTTPS://EXAMPLE.COM/Path'), ['HTTPS://EXAMPLE.COM/Path']);
  assert.deepEqual(urls('http://[::1]:8080/x'), ['http://[::1]:8080/x']);
  assert.deepEqual(urls('http://user:pw@host.example/'), ['http://user:pw@host.example/']);
  assert.deepEqual(urls('a http://a.test b https://b.test c'), ['http://a.test', 'https://b.test']);
  assert.deepEqual(urls('https://münchen.example/straße'), ['https://münchen.example/straße'], 'non-ASCII is part of a URL');
  assert.deepEqual(urls('https://example.com/%E2%9C%93?q=a%20b'), ['https://example.com/%E2%9C%93?q=a%20b']);
});

test('urls: trailing punctuation is not part of it; parentheses and brackets are kept only when balanced', () => {
  const cases = [
    ['see https://x.org/a.', 'https://x.org/a'], ['https://x.org/a, and', 'https://x.org/a'], ['https://x.org/a; b', 'https://x.org/a'],
    ['https://x.org/a: b', 'https://x.org/a'], ['is it https://x.org/a?', 'https://x.org/a'], ['https://x.org/a!', 'https://x.org/a'], ['https://x.org/a...', 'https://x.org/a'],
    ['(see https://x.org/a)', 'https://x.org/a'], ['[https://x.org/a]', 'https://x.org/a'], ['{https://x.org/a}', 'https://x.org/a'],
    ['(https://x.org/a).', 'https://x.org/a'], ['"https://x.org/a"', 'https://x.org/a'], ["'https://x.org/a'", 'https://x.org/a'], ['<https://x.org/a>', 'https://x.org/a'],
    ['https://en.wikipedia.org/wiki/Foo_(bar)', 'https://en.wikipedia.org/wiki/Foo_(bar)'], ['(https://en.wikipedia.org/wiki/Foo_(bar))', 'https://en.wikipedia.org/wiki/Foo_(bar)'],
    ['https://x.org/a_(b)_(c).', 'https://x.org/a_(b)_(c)'], ['https://x.org/a(b', 'https://x.org/a(b'], ['https://x.org/a?q=[1]', 'https://x.org/a?q=[1]'],
    ['https://x.org/a))', 'https://x.org/a'], ['https://x.org/a)),.', 'https://x.org/a'], ['“https://x.org/a”', 'https://x.org/a'], ['‘https://x.org/a’', 'https://x.org/a'],
    ['`https://x.org/a`', 'https://x.org/a'], ['**https://x.org/a**', 'https://x.org/a'], ['https://x.org/a…', 'https://x.org/a'], ['url=https://x.org/a&b=1', 'https://x.org/a&b=1'],
  ];
  for (const [text, want] of cases) assert.deepEqual(urls(text), [want], text);
  assert.deepEqual(urls('https://x.org/a\\b'), ['https://x.org/a'], 'a backslash ends it');
});

test('urls: only http and https are ever links', () => {
  for (const t of ['javascript:alert(1)', 'JaVaScRiPt://x', 'data:text/html,<script>', 'file:///etc/passwd', 'ftp://host/x', 'vbscript://x', 'mailto://a@b', 'ws://x.test', 'git+https://x.test/r.git', 'xhttps://x.test', 'ahttp://x.test', 'httpx://x.test', 'http//x.test', 'https:/x.test']) {
    assert.deepEqual(urls(t), [], t);
  }
  assert.deepEqual(urls('x javascript://%0Aalert(1) https://ok.test/'), ['https://ok.test/'], 'an unsafe neighbour does not stop a safe one');
  assert.deepEqual(urls('x-http://a.test'), [], 'letters or - in front: not ours');
  assert.deepEqual(urls('(http://a.test)'), ['http://a.test']);
  assert.deepEqual(urls('=http://a.test'), ['http://a.test']);
});

test('urls: nothing after the scheme, or no host, is not a link', () => {
  for (const t of ['http://', 'https://.', 'http:///x', 'https://,', 'http:// x', 'https://-', 'http://?q=1', 'https://:80/']) assert.deepEqual(urls(t), [], t);
  assert.deepEqual(urls('https://a'), ['https://a']);
});

test('safeHttpUrl: the last gate (also run at click time)', () => {
  assert.equal(safeHttpUrl('https://example.com/a'), 'https://example.com/a');
  for (const bad of ['', 'javascript:alert(1)', 'data:text/plain,x', 'file:///x', 'https://', 'https://a b', 'https://a\nb', 'https://a"b', "https://a'b", 'https://a<b', 'https://a`b', 'https://a\\b', 'https://a\u0000b', 'https://a\u009db', `https://${'a'.repeat(MAX_URL)}`, 'HTTP:/x', ' https://a.test', 'https://a.test ', 'https://%zz', null, undefined, 5]) {
    assert.equal(safeHttpUrl(bad), null, JSON.stringify(bad)?.slice(0, 40));
  }
  assert.equal(safeHttpUrl(`https://a.test/${'a'.repeat(MAX_URL - 'https://a.test/'.length)}`)?.length, MAX_URL, 'exactly 2000 is accepted');
  assert.equal(safeHttpUrl(`https://a.test/${'a'.repeat(MAX_URL - 'https://a.test/'.length + 1)}`), null, '2001 is not (the SDK refuses it)');
});

test('urls: a long one is not a link (more than 2000 characters), and does not hide the next one', () => {
  const ok = `https://a.test/${'p'.repeat(MAX_URL - 'https://a.test/'.length)}`;
  assert.deepEqual(urls(`x ${ok} y`), [ok]);
  assert.deepEqual(urls(`x ${ok}Z y`), []);
  assert.deepEqual(urls(`x https://a.test/${'p'.repeat(5000)} and https://b.test/ok`), ['https://b.test/ok']);
  assert.deepEqual(urls(`https://a.test/${'p'.repeat(1980)}.`), [`https://a.test/${'p'.repeat(1980)}`]);
});

test('urls: split across lines or chunks are NOT joined (each line is on its own)', () => {
  assert.deepEqual(urls('https://example.com/very/lo'), ['https://example.com/very/lo']);
  assert.deepEqual(urls('ng/path'), []);
  const v = new AnsiView();
  v.feed('https://example.com/ver'); v.feed('y/long\n');
  assert.match(v.lineHtml(0), /data-s="0" data-e="29"/, 'chunks of ONE line are one line: joined by the terminal model');
  const w = new AnsiView();
  w.feed('https://example.com/ver\ny/long\n');
  assert.match(w.lineHtml(0), /data-e="23"/);
  assert.doesNotMatch(w.lineHtml(1), /class="lk/);
});

// ---- paths ----------------------------------------------------------------------------------------------------------------------------

test('paths: file:line and file:line:col in the usual places', () => {
  assert.deepEqual(paths('src/app/main.ts:42'), ['src/app/main.ts:42']);
  assert.deepEqual(paths('at foo (src/app/main.ts:42:7)'), ['src/app/main.ts:42:7']);
  assert.deepEqual(paths('error: ./a/b.py:10: bad'), ['./a/b.py:10']);
  assert.deepEqual(paths('--> src/main.rs:4:5'), ['src/main.rs:4:5']);
  assert.deepEqual(paths('/abs/path/to/file.go:5:1: undefined'), ['/abs/path/to/file.go:5:1']);
  assert.deepEqual(paths('~/code/x.sh:3'), ['~/code/x.sh:3']);
  assert.deepEqual(paths('../up/two.json:9'), ['../up/two.json:9']);
  assert.deepEqual(paths('main.go:12'), ['main.go:12'], 'a known extension without a folder');
  assert.deepEqual(paths('Makefile:12: recipe for target'), ['Makefile:12']);
  assert.deepEqual(paths('src/Dockerfile:3'), ['src/Dockerfile:3']);
  assert.deepEqual(paths('node_modules/@types/node/index.d.ts:55:3'), ['node_modules/@types/node/index.d.ts:55:3']);
  assert.deepEqual(paths('a.ts:1 b.ts:2:3 c/d.rb:4'), ['a.ts:1', 'b.ts:2:3', 'c/d.rb:4']);
  assert.deepEqual(paths('日本語/ファイル.py:7'), ['日本語/ファイル.py:7']);
  assert.deepEqual(paths('dir with/space.ts:3'), ['with/space.ts:3'], 'a space ends the path (only the part after it is taken)');
  assert.deepEqual(paths('file.ts:12:'), ['file.ts:12'], 'a trailing colon is not part of it');
  assert.deepEqual(paths('"src/x.ts:9"'), ['src/x.ts:9']);
  const l = findLinks('see src/x.ts:12:34!')[0];
  assert.deepEqual([l.kind, l.path, l.line, l.col], ['path', 'src/x.ts', 12, 34]);
  assert.deepEqual([findLinks('a.ts:7')[0].col], [null]);
});

test('paths: what is not a path (no line number, hosts, times, versions, drives, urls)', () => {
  for (const t of ['src/main.ts', 'main.ts:abc', 'example.com:443', '10.0.0.1:80', '12:30:45', 'localhost:3000', 'a.b:c', 'foo:12', 'v1.2.3:4', 'file.ts:12abc', 'a.py:1.5', 'C:\\dir\\a.ts:3', 'name.verylongextension:5', 'x.c0m:9', ':12', '-x.ts:3x', 'host.example.org:8080/path']) {
    assert.deepEqual(paths(t), [], t);
  }
  assert.deepEqual(paths('http://x.com/a.js:3'), [], 'inside a URL it is part of the URL');
  assert.deepEqual(urls('http://x.com/a.js:3'), ['http://x.com/a.js:3']);
  assert.deepEqual(all('http://x.com/a.js:3 and b.js:9'), ['http://x.com/a.js:3', 'b.js:9']);
  assert.deepEqual(paths('C:/dir/a.ts:3'), [], 'a Windows drive is not handled');
});

test('links: sorted, no overlaps, capped per line', () => {
  const l = findLinks('b.ts:2 https://a.test/x a.ts:1');
  assert.deepEqual(l.map((x) => x.start), [...l.map((x) => x.start)].sort((a, b) => a - b));
  for (let i = 1; i < l.length; i++) assert.ok(l[i].start >= l[i - 1].end);
  assert.equal(findLinks(Array.from({ length: 100 }, (_, i) => `https://a.test/${i}`).join(' ')).length, MAX_LINKS_PER_LINE);
  assert.equal(findLinks(Array.from({ length: 100 }, (_, i) => `a${i}.ts:${i}`).join(' ')).length, MAX_LINKS_PER_LINE);
  assert.equal(findLinks(Array.from({ length: 100 }, (_, i) => (i % 2 ? `https://a.test/${i}` : `a${i}.ts:${i}`)).join(' ')).length, MAX_LINKS_PER_LINE);
  assert.deepEqual(findLinks(''), []);
  assert.deepEqual(findLinks('abc'), []);
});

// ---- hostile input: no catastrophic backtracking, linear time --------------------------------------------------------------------

test('hostile 1 MB inputs are scanned in linear time (no regular expression can blow up)', () => {
  const MB = 1024 * 1024;
  const inputs = {
    'http:// repeated': 'http://'.repeat(Math.ceil(MB / 7)),
    '://': '://'.repeat(Math.ceil(MB / 3)),
    'one huge url': `https://a.test/${'a'.repeat(MB)}`,
    'urls without spaces': 'https://a.b/'.repeat(Math.ceil(MB / 12)),
    'closers': `https://a.test/${')'.repeat(MB)}`,
    'openers': `https://a.test/${'('.repeat(MB)}`,
    'colons and digits': ':1'.repeat(MB / 2),
    'a:1 many': 'a.ts:1 '.repeat(Math.ceil(MB / 7)),
    'path chars then colon': `${'a'.repeat(MB)}:1`,
    'path chars, colon, repeated': `${'a/'.repeat(600)}x.ts:1 `.repeat(Math.ceil(MB / 1210)),
    'dots and slashes': './'.repeat(MB / 2),
    'unicode': 'é'.repeat(MB / 2),
    'spaces': ' '.repeat(MB),
    'trailing punct': `https://a.test/${'.,;:!?'.repeat(MB / 6)}`,
    'mixed hostile': 'http://[::1 https://a.b/(((( ):1:1:1 ://:/ http:// '.repeat(Math.ceil(MB / 50)),
  };
  for (const [name, text] of Object.entries(inputs)) {
    const t0 = performance.now();
    const found = findLinks(text);
    const ms = performance.now() - t0;
    assert.ok(ms < 300, `${name}: ${ms.toFixed(0)} ms`);
    assert.ok(found.length <= MAX_LINKS_PER_LINE, name);
    for (const l of found) assert.ok(l.end <= 20_000, `${name}: only the start of a long line is searched`);
  }
  // the same through the view (one line of 1 MB, then many lines)
  const v = new AnsiView();
  v.feed(`${'x'.repeat(1024 * 1024)} https://a.test/\n`);
  const t1 = performance.now();
  const html = v.lineHtml(0);
  assert.ok(performance.now() - t1 < 500);
  assert.ok(!html.includes('class="lk'), 'past the first 20 000 characters of a line nothing is searched');
});

// ---- rendering: escaped HTML, styles, budgets ------------------------------------------------------------------------------------

// Every tag in `html` must be one of our spans, with attributes from a closed list (numbers, or the style the view builds itself); no other `<`
// or `>` may remain and every `&` is an entity: what the program printed is only ever element TEXT. (A `"` in text is harmless: it is not in an attribute.)
const assertSafeHtml = (html) => {
  let rest = html;
  rest = rest.replace(/<span class="lk (?:u|p)" data-s="\d+" data-e="\d+">/g, '').replace(/<span style="[^"<>]*">/g, '').replace(/<\/span>/g, '');
  assert.ok(!/[<>]/.test(rest), `unescaped characters left: ${JSON.stringify(rest.match(/.{0,20}[<>].{0,20}/)?.[0])}`);
  assert.ok(!/&(?!amp;|lt;|gt;)/.test(rest), 'every & is escaped');
};
const textOf = (html) => html.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

test('render: the link is a span with numbers only; the text around it stays escaped; the visible text is unchanged', () => {
  const v = new AnsiView();
  v.feed('a <b> & "c" https://x.test/a?b=1&c=<2>"3" end\n');
  const html = v.lineHtml(0);
  assertSafeHtml(html);
  assert.equal(textOf(html), 'a <b> & "c" https://x.test/a?b=1&c=<2>"3" end');
  assert.match(html, /<span class="lk u" data-s="12" data-e="\d+">https:\/\/x\.test\/a\?b=1&amp;c=<\/span>/);
  assert.ok(!html.includes('href'), 'no href: the iframe can never navigate by itself');
  assert.ok(!html.includes('javascript'));
});

test('render: hostile text never becomes markup, whatever it contains', () => {
  const hostile = [
    'https://x.test/"><img src=x onerror=alert(1)>', 'https://x.test/<script>alert(1)</script>', '<a href="javascript:alert(1)">https://x.test/</a>',
    'file.ts:1"><svg onload=alert(1)>', '"><script>alert(1)</script>src/a.ts:3', 'https://x.test/&lt;b&gt;&amp;', '&amp;lt; https://x.test/&#x22; onclick=alert(1)',
    'https://x.test/\u0000\u001b[31m', 'https://x.test/a</span><span class="lk u" data-s="0" data-e="9999">',
  ];
  for (const h of hostile) {
    const v = new AnsiView();
    v.feed(`${h}\n`);
    const html = v.lineHtml(0);
    assertSafeHtml(html);
    assert.equal(textOf(html), v.lineText(0), h);
  }
});

test('render: a link crossing a change of style is cut at the runs; colors, bold and the text survive', () => {
  const v = new AnsiView();
  v.feed('go \x1b[31mhttps://exa\x1b[1mmple.com/a\x1b[0m/b now \x1b[32msrc/x.ts:\x1b[0m12\n');
  const html = v.lineHtml(0);
  assertSafeHtml(html);
  assert.equal(textOf(html), 'go https://example.com/a/b now src/x.ts:12');
  assert.equal((html.match(/class="lk u"/g) ?? []).length, 3, 'one span per piece: red, red+bold, plain');
  assert.ok((html.match(/data-s="3" data-e="26"/g) ?? []).length === 3, 'all pieces carry the same offsets');
  assert.match(html, /<span class="lk u" data-s="3" data-e="26"><span style="color:var\(--a1\)">https:\/\/exa<\/span><\/span>/);
  assert.match(html, /font-weight:700/);
  assert.equal((html.match(/class="lk p"/g) ?? []).length, 2, 'the path is cut by the green/plain change too');
  // overwriting (\r progress), erase and cursor moves still give the text the terminal model has
  const p = new AnsiView();
  p.feed('download https://a.test/x 10%\rdownload https://a.test/x 99%\n');
  assert.equal(textOf(p.lineHtml(0)), 'download https://a.test/x 99%');
});

test('render: the offsets point into the line text, so the click can look the link up again', () => {
  const v = new AnsiView();
  v.feed('x \x1b[4m\x1b[0mhttps://a.test/p, src/q.ts:5:6 y\n');
  const html = v.lineHtml(0);
  const spans = [...html.matchAll(/data-s="(\d+)" data-e="(\d+)"/g)];
  const text = v.lineText(0);
  const found = findLinks(text);
  assert.deepEqual(spans.map((m) => [Number(m[1]), Number(m[2])]), found.map((l) => [l.start, l.end]));
  assert.equal(text.slice(found[0].start, found[0].end), 'https://a.test/p');
  assert.equal(text.slice(found[1].start, found[1].end), 'src/q.ts:5:6');
});

test('render: plain lines are as before (no span, fast path); empty lines stay a zero-width space', () => {
  const v = new AnsiView();
  v.feed('plain text 12:30\n\n\x1b[31mred\x1b[0m\n');
  assert.equal(v.lineHtml(0), 'plain text 12:30');
  assert.equal(v.lineHtml(1), '\u200b');
  assert.equal(v.lineHtml(2), '<span style="color:var(--a1)">red</span>');
});

test('render: at most MAX_LINKS_PER_BLOCK links in a block, kept stable when lines are drawn again, and freed when a line stops having links', () => {
  const v = new AnsiView();
  const n = 300;
  let text = '';
  for (let i = 0; i < n; i++) text += `${Array.from({ length: 10 }, (_, k) => `https://a.test/${i}/${k}`).join(' ')}\n`;
  v.feed(text);
  const count = (i) => (v.lineHtml(i).match(/class="lk/g) ?? []).length;
  let total = 0;
  for (let i = 0; i < n; i++) total += count(i);
  assert.equal(total, MAX_LINKS_PER_BLOCK, 'the budget is used up and not exceeded');
  assert.equal(count(0), 10);
  assert.equal(count(n - 1), 0, 'later lines get none once it is used up');
  let again = 0;
  for (let i = 0; i < n; i++) again += count(i); // drawn a second time (a dirty line, a window that moves): same result
  assert.equal(again, MAX_LINKS_PER_BLOCK);
  assert.equal(count(0), 10);
});

test('render: every line of a 2000+ line output can be drawn with links (what a window or an expanded fold does)', () => {
  const v = new AnsiView();
  let text = '';
  for (let i = 0; i < 6000; i++) text += `line ${i} see src/f${i}.ts:${i} ok\n`;
  v.feed(text);
  const t0 = performance.now();
  let withLinks = 0;
  for (let i = 4000; i < 6000; i++) { const h = v.lineHtml(i); assertSafeHtmlFast(h); if (h.includes('class="lk p"')) withLinks++; }
  assert.equal(withLinks, 2000, 'a window of 2000 lines drawn on its own');
  assert.ok(performance.now() - t0 < 1500, `${(performance.now() - t0).toFixed(0)} ms`);
});
function assertSafeHtmlFast(h) { assert.ok(!/[<>]/.test(h.replace(/<span class="lk p" data-s="\d+" data-e="\d+">/g, '').replace(/<\/span>/g, ''))); }
