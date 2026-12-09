import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AnsiView } from '../src/core/ansi.ts';
import {
  cleanLine, DEFAULT_AUTO, linesLabel, MAX_KEPT, normalizeAuto, parseFold, previewFromLines, previewOfText, serializeFold,
  shouldAutoCollapse, toggleDecision, createPendingToggle, PENDING_TOGGLE_MS,
} from '../src/core/collapse.ts';

test('preview: first non-blank line, ANSI removed, trimmed, and the line count', () => {
  assert.deepEqual(previewOfText('\n  \n  \x1b[31mfirst\x1b[0m line  \nsecond\nthird\n\n'), { first: 'first line', lines: 5 });
  assert.deepEqual(previewOfText('only'), { first: 'only', lines: 1 });
});

test('preview: empty output has no line and a count of 0; trailing blank lines are not counted', () => {
  assert.deepEqual(previewOfText(''), { first: '', lines: 0 });
  assert.deepEqual(previewOfText('\n\n  \n'), { first: '', lines: 0 });
  assert.equal(previewOfText('a\r\nb\r\n\r\n').lines, 2);
});

test('preview: OSC links, title sequences, cursor moves and control characters are stripped', () => {
  assert.equal(cleanLine('\x1b]8;;http://x\x07link\x1b]8;;\x07 \x1b[2K\x1b[1Gdone\x00\x07'), 'link done');
  assert.equal(cleanLine('a\tb'), 'a b');
  assert.equal(cleanLine('10%\r50%\r100%'), '100%');
});

test('preview: a long line is cut with an ellipsis', () => {
  const p = previewOfText('x'.repeat(500), 50);
  assert.equal(p.first.length, 50);
  assert.ok(p.first.endsWith('…'));
});

test('preview works line by line, so the caller never joins the whole output', () => {
  const v = new AnsiView();
  v.feed('\r\n\x1b[32mgreen\x1b[0m\r\nb\r\nc\r\n');
  assert.deepEqual(previewFromLines(v.lineCount(), (i) => v.lines[i].runs.map((r) => r.t).join('')), { first: 'green', lines: 4 });
  let reads = 0;
  previewFromLines(1_000_000, (i) => { reads++; return i === 2 ? 'hit' : ''; });
  assert.equal(reads, 3, 'stops at the first non-blank line');
});

test('label: singular, plural, thousands, none', () => {
  assert.deepEqual([0, 1, 2, 12345].map(linesLabel), ['no output', '1 line', '2 lines', '12,345 lines']);
});

test('auto-collapse: only finished, successful and longer than N lines; off by default', () => {
  const on = { enabled: true, minLines: 30 };
  assert.equal(shouldAutoCollapse({ state: 'done', exit: 0 }, 31, on), true);
  assert.equal(shouldAutoCollapse({ state: 'done', exit: 0 }, 30, on), false);
  assert.equal(shouldAutoCollapse({ state: 'done', exit: 1 }, 500, on), false);
  assert.equal(shouldAutoCollapse({ state: 'running', exit: null }, 500, on), false);
  assert.equal(shouldAutoCollapse({ state: 'done', exit: 0 }, 500, DEFAULT_AUTO), false);
});

test('auto-collapse settings are validated', () => {
  assert.deepEqual(normalizeAuto(undefined), DEFAULT_AUTO);
  assert.deepEqual(normalizeAuto({ enabled: true, minLines: 12.4 }), { enabled: true, minLines: 12 });
  assert.deepEqual(normalizeAuto({ enabled: 'yes', minLines: -5 }), { enabled: false, minLines: 1 });
  assert.deepEqual(normalizeAuto({ enabled: true, minLines: 'x' }), { enabled: true, minLines: DEFAULT_AUTO.minLines });
});

test('fold state round-trips and is dropped when the service restarted (other boot)', () => {
  const fold = new Map([[3, true], [4, false], [9, true]]);
  const saved = serializeFold(fold, [3, 4], 111);
  assert.deepEqual(saved, { boot: 111, items: { 3: 1, 4: 0 } }, 'block 9 is gone, so it is not kept');
  assert.deepEqual([...parseFold(JSON.parse(JSON.stringify(saved)), 111)], [[3, true], [4, false]]);
  assert.equal(parseFold(saved, 222).size, 0);
  assert.equal(parseFold(null, 1).size, 0);
  assert.equal(parseFold({ boot: 1, items: { a: 1, 2: 7, 5: 1 } }, 1).size, 1, 'junk entries are ignored');
});

test('toggle decision: the arrow always works, even with a selection elsewhere or a double click', () => {
  const base = { onFold: false, onControl: false, onCmdText: false, detail: 1, selectionInCmd: false };
  assert.equal(toggleDecision({ ...base, onFold: true }), 'now');
  assert.equal(toggleDecision({ ...base, onFold: true, detail: 2 }), 'now');
  assert.equal(toggleDecision({ ...base, onFold: true, selectionInCmd: true }), 'now');
});

test('toggle decision: a selection outside the command (cmd+A, output text) does not block the header', () => {
  const base = { onFold: false, onControl: false, onCmdText: false, detail: 1, selectionInCmd: false };
  assert.equal(toggleDecision(base), 'now');
  assert.equal(toggleDecision({ ...base, detail: 2 }), 'now', 'empty header area: two clicks are two toggles');
});

test('toggle decision: selecting in the command is not a toggle; a lone click on it waits for a possible double click', () => {
  const base = { onFold: false, onControl: false, onCmdText: true, detail: 1, selectionInCmd: false };
  assert.equal(toggleDecision(base), 'wait');
  assert.equal(toggleDecision({ ...base, detail: 2 }), 'no');
  assert.equal(toggleDecision({ ...base, detail: 3 }), 'no');
  assert.equal(toggleDecision({ ...base, selectionInCmd: true }), 'no');
  assert.equal(toggleDecision({ ...base, onCmdText: false, selectionInCmd: true }), 'no', 'a click elsewhere while the command text is selected only deselects');
});

test('toggle decision: other buttons never toggle', () => {
  assert.equal(toggleDecision({ onFold: false, onControl: true, onCmdText: false, detail: 1, selectionInCmd: false }), 'no');
});

test('fold state never keeps more than the service keeps', () => {
  const ids = Array.from({ length: 300 }, (_, i) => i + 1);
  const fold = new Map(ids.map((id) => [id, true]));
  const saved = serializeFold(fold, ids, 1);
  assert.equal(Object.keys(saved.items).length, MAX_KEPT);
  assert.ok(saved.items['300'] === 1 && saved.items['1'] === undefined, 'the newest are kept');
});

// Fake timers: nothing runs until tick(ms); a block is a pending toggle plus a fold flag, wired like the panel does.
const fake = () => {
  let now = 0;
  let nextHandle = 1;
  const timers = new Map();
  return {
    set: (fn, ms) => { const h = nextHandle++; timers.set(h, { at: now + ms, fn }); return h; },
    clear: (h) => { timers.delete(h); },
    tick: (ms) => {
      now += ms;
      for (const [h, t] of [...timers]) if (t.at <= now && timers.has(h)) { timers.delete(h); t.fn(); }
    },
    count: () => timers.size,
  };
};
const block = () => {
  const f = fake();
  const b = { collapsed: false, alive: true, pending: createPendingToggle(f.set, f.clear), f };
  // The panel's setCollapsed: whoever changes the state cancels the waiting click first.
  b.setCollapsed = (v) => { b.pending.cancel(); b.collapsed = v; };
  b.clickText = () => b.pending.schedule(() => b.setCollapsed(!b.collapsed), () => b.alive);
  return b;
};

test('pending toggle: a lone click on the command fires once after the delay', () => {
  const b = block();
  b.clickText();
  assert.equal(b.pending.pending, true);
  b.f.tick(PENDING_TOGGLE_MS - 1);
  assert.equal(b.collapsed, false, 'not yet');
  b.f.tick(1);
  assert.equal(b.collapsed, true);
  b.f.tick(5000);
  assert.equal(b.collapsed, true, 'fires only once');
  assert.equal(b.pending.pending, false);
});

test('pending toggle: the second click of a double-click cancels it', () => {
  const b = block();
  b.clickText();
  b.f.tick(100);
  b.pending.cancel(); // detail > 1
  b.f.tick(1000);
  assert.equal(b.collapsed, false);
  assert.equal(b.f.count(), 0, 'no timer left behind');
});

test('pending toggle: an immediate toggle (arrow, empty header area) cancels the waiting one, so there is exactly one toggle', () => {
  const b = block();
  b.clickText();
  b.f.tick(100);
  b.setCollapsed(!b.collapsed); // the "now" path goes through setCollapsed
  b.f.tick(1000);
  assert.equal(b.collapsed, true, 'toggled once, not twice');
});

test('pending toggle: fold/unfold all cancels the waiting click', () => {
  const b = block();
  b.clickText();
  b.f.tick(100);
  b.setCollapsed(true); // setAll(true)
  b.f.tick(1000);
  assert.equal(b.collapsed, true, 'not flipped back by the late timer');
  b.clickText();
  b.f.tick(100);
  b.setCollapsed(true); // setAll(true) when it was already folded still cancels
  b.f.tick(1000);
  assert.equal(b.collapsed, true);
});

test('pending toggle: a block removed in the meantime does not fire', () => {
  const b = block();
  b.clickText();
  b.alive = false;
  b.f.tick(1000);
  assert.equal(b.collapsed, false);
  assert.equal(b.pending.pending, false);
});

test('pending toggle: a new click replaces the earlier wait (one timer, the delay restarts)', () => {
  const b = block();
  b.clickText();
  b.f.tick(200);
  b.clickText();
  assert.equal(b.f.count(), 1);
  b.f.tick(100);
  assert.equal(b.collapsed, false);
  b.f.tick(150);
  assert.equal(b.collapsed, true);
});
