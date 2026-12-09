import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('xterm.js is pinned to exact versions and bundled: nothing is loaded from the network', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const name of ['@xterm/xterm', '@xterm/addon-fit']) assert.match(pkg.dependencies[name], /^\d+\.\d+\.\d+$/, `${name} is pinned to an exact version (no ^ or ~)`);
  assert.equal(pkg.dependencies['@xterm/xterm'], '6.0.0');
  const html = read('panel/index.html');
  assert.ok(html.includes('.xterm-char-measure-element') && html.includes('.xterm .xterm-screen'), 'xterm.css is inlined');
  assert.ok(!/<link\b[^>]*\bhref=/i.test(html), 'no <link href>');
  assert.ok(!/<script\b[^>]*\bsrc=/i.test(html), 'no <script src>');
  assert.ok(!/@import\s+url|url\(\s*["']?https?:/i.test(html), 'no CSS import or remote url()');
  assert.ok(html.includes('new Terminal') || html.includes('xterm'), 'the terminal is in the page');
  const main = read('panel/main.js');
  assert.ok(html.includes(main), 'panel/index.html contains panel/main.js exactly (the generated files are in sync)');
  assert.ok(!/\bimport\s*\(\s*["']https?:/.test(main) && !/\bfetch\(\s*["']https?:/.test(main), 'no fetch / import of a remote URL');
});

test('the build never lets a "$" in the bundle be read as a replacement pattern (String.replace with a function)', () => {
  assert.ok(/replace\('<!-- SCRIPT_BUNDLE -->',\s*\(\)\s*=>/.test(read('scripts/build.mjs')));
  assert.ok(/replace\('<!-- SCRIPT_BUNDLE -->',\s*\(\)\s*=>/.test(read('scripts/preview/run.mjs')));
});
