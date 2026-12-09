import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AnsiView } from '../src/core/ansi.ts';

const view = (...chunks) => { const v = new AnsiView(); for (const c of chunks) v.feed(c); return v; };

test('plain lines, CRLF, trailing blank lines trimmed', () => {
  assert.equal(view('a\r\nb\r\n\r\n').text(), 'a\nb');
});

test('colors become spans with palette variables, 256 and truecolor', () => {
  const v = view('\x1b[31mred\x1b[0m \x1b[38;5;196mx\x1b[0m \x1b[38;2;1;2;3my');
  const html = v.lineHtml(0);
  assert.match(html, /color:var\(--a1\)">red/);
  assert.match(html, /color:#ff0000">x/);
  assert.match(html, /color:#010203">y/);
  assert.equal(v.text(), 'red x y');
});

test('carriage return overwrites (progress bar) and erase-line clears the tail', () => {
  assert.equal(view('10%\r50%\r100%').text(), '100%');
  assert.equal(view('long text here\r\x1b[Kshort').text(), 'short');
  assert.equal(view('abcdef\rXY').text(), 'XYcdef');
});

test('cursor up rewrites the previous line', () => {
  assert.equal(view('one\r\ntwo\r\n\x1b[2A\rONE').text().split('\n')[0], 'ONE');
});

test('sequences split across chunks are completed', () => {
  assert.equal(view('a\x1b', '[3', '1mb\x1b[0m').lineHtml(0).includes('color:var(--a1)">b'), true);
});

test('OSC, charset and unknown CSI are swallowed; tabs align', () => {
  assert.equal(view('\x1b]0;title\x07x\x1b(By\x1b[?25lz').text(), 'xyz');
  assert.equal(view('a\tb').text(), 'a       b');
});

test('html is escaped', () => {
  assert.equal(view('<b>&').lineHtml(0), '&lt;b&gt;&amp;');
});

test('reverse video swaps colors', () => {
  assert.match(view('\x1b[7mx').lineHtml(0), /color:var\(--oc-bg\);background:var\(--oc-fg\)/);
});
