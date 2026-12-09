import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// A static check of the compact header's CSS (there is no browser in `npm test`). The REAL measurement, with getBoundingClientRect at 320/360/390/480/700/900/1290 px
// in both themes, is the "layout check" button of the preview (scripts/preview/mock-host.ts, see the README). What this keeps from being undone by accident:
// in a narrow PANE the compact header must wrap, let the command shrink, flatten the meta box and give the actions a row of their own.
const html = readFileSync(new URL('../src/panel/index.html', import.meta.url), 'utf8');

const containerBlock = (css, query) => {
  const at = css.indexOf(`@container (${query}) {`);
  assert.ok(at !== -1, `no @container (${query})`);
  let depth = 0;
  for (let i = css.indexOf('{', at); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error('unbalanced');
};

test('compact header: in a narrow pane it wraps, the command shrinks, the meta box is flattened, the actions get their own row', () => {
  const block = containerBlock(html, 'max-width: 880px');
  for (const needle of [
    'html.compact .bhead { flex-wrap: wrap',
    'html.compact .meta { display: contents; }',
    'html.compact .meta > * { flex: none; }',
    'html.compact .cmdrow { flex: 1 1 6em; min-width: 0; }',
    'html.compact .meta .actions { order: 5; flex: 0 0 100%; min-width: 0; max-width: 100%; flex-wrap: wrap;',
  ]) assert.ok(block.includes(needle), `missing in the narrow-pane rules: ${needle}`);
});

test('compact header: the command always can shrink (min-width 0 all the way down) and is cut with an ellipsis; the pane is the container', () => {
  assert.match(html, /\.pane \{ container-type: inline-size; \}/, 'the width that counts is the pane\'s, not the window\'s');
  assert.match(html, /\.cmdrow \{ flex: 1; min-width: 0;/);
  assert.match(html, /html\.compact \.cmd \{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/);
  assert.match(html, /\.cmd \{[^}]*min-width: 0;/);
  assert.match(html, /\.meta \{[^}]*flex: none;/, 'wide: the status box never shrinks (it is the command that gives way)');
});

test('compact header: the actions are hidden until hover, selection or keyboard focus, and never positioned over the status', () => {
  assert.match(html, /html\.compact \.meta \.actions \{ display: none; position: static;/);
  assert.match(html, /html\.compact \.block:hover \.meta \.actions, html\.compact \.block\.selected \.meta \.actions, html\.compact \.block:focus-within \.meta \.actions \{ display: flex; \}/);
  assert.ok(!/html\.compact[^{]*\.actions[^{]*\{[^}]*position: absolute/.test(html), 'no absolute actions in compact mode');
});

test('narrow panes: the search bar and the block filter bar wrap, and their field can shrink, so nothing is cut at the divider\'s minimum (120 px)', () => {
  assert.match(html, /\.fbar, \.psearch \{ display: flex; flex-wrap: wrap;[^}]*min-width: 0;/);
  assert.match(html, /\.fq, \.sq \{ flex: 1 1 7em; min-width: 0;/);
});
