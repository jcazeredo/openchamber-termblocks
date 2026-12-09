import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  afterClose, clampRatio, DIVIDER_PX, effectiveOrientation, emptyLayout, focusedSession, isSplit, MIN_PANE_PX, nudgeRatio, parseLayout,
  ratioFromDrag, reconcile, serializeLayout, showSession, single, splitLayout, splitPick, unsplit,
} from '../src/core/layout.ts';

const two = (a, b, focused = 0, extra = {}) => ({ orientation: 'row', ratio: 0.5, panes: [a, b], focused, ...extra });

test('ratio: both panes keep their minimum, at both ends', () => {
  const total = 1000;
  const usable = total - DIVIDER_PX;
  const lo = MIN_PANE_PX / usable;
  assert.equal(clampRatio(0.5, total), 0.5);
  assert.equal(clampRatio(0, total), lo);
  assert.equal(clampRatio(1, total), 1 - lo);
  assert.ok(Math.abs(clampRatio(0.01, total) * usable - MIN_PANE_PX) < 1e-9, 'the first pane is exactly the minimum');
  assert.ok(Math.abs((1 - clampRatio(0.99, total)) * usable - MIN_PANE_PX) < 1e-9, 'so is the second');
});

test('ratio: no room for two minimum panes means 50/50; junk input is 50/50 too', () => {
  assert.equal(clampRatio(0.9, 2 * MIN_PANE_PX), 0.5, 'exactly one divider short');
  assert.equal(clampRatio(0.1, 100), 0.5);
  assert.equal(clampRatio(NaN, 1000), 0.5);
  assert.equal(clampRatio(0.3, NaN), 0.5);
  assert.equal(clampRatio(0.3, 2 * MIN_PANE_PX + DIVIDER_PX), 0.5, 'exactly enough room: only 50/50 fits');
});

test('drag: moves by the pixels dragged and stops at the limits', () => {
  const total = 1006; // 1000 usable
  assert.equal(ratioFromDrag(0.5, 100, total), 0.6);
  assert.equal(ratioFromDrag(0.5, -100, total), 0.4);
  assert.equal(ratioFromDrag(0.5, 100000, total), 1 - MIN_PANE_PX / 1000);
  assert.equal(ratioFromDrag(0.5, -100000, total), MIN_PANE_PX / 1000);
  assert.equal(ratioFromDrag(0.5, 40, 10), 0.5, 'a tiny panel does not resize');
});

test('arrow keys on the divider move it a step each way and respect the limits', () => {
  assert.equal(nudgeRatio(0.5, 1, 1006), 0.52);
  assert.equal(nudgeRatio(0.5, -1, 1006), 0.48);
  assert.equal(nudgeRatio(0.12, -1, 1006), MIN_PANE_PX / 1000);
  assert.equal(nudgeRatio(0.88, 1, 1006), 1 - MIN_PANE_PX / 1000);
});

test('a narrow panel shows side by side as one above the other; the choice itself is untouched', () => {
  assert.equal(effectiveOrientation('row', 700), 'row');
  assert.equal(effectiveOrientation('row', 479), 'column');
  assert.equal(effectiveOrientation('column', 2000), 'column');
  assert.equal(effectiveOrientation('column', 100), 'column');
  assert.equal(effectiveOrientation('row', NaN), 'column');
});

test('clicking a tab: it goes into the focused pane; a tab already shown only moves the focus', () => {
  const l = two('s1', 's2', 0);
  assert.deepEqual(showSession(l, 's3').panes, ['s3', 's2']);
  assert.deepEqual(showSession(two('s1', 's2', 1), 's3').panes, ['s1', 's3']);
  const moved = showSession(l, 's2');
  assert.deepEqual(moved.panes, ['s1', 's2'], 'no duplicate, nothing replaced');
  assert.equal(moved.focused, 1);
  assert.equal(showSession(l, 's1'), l, 'already focused: the same layout');
  assert.deepEqual(showSession(single('s1'), 's4').panes, ['s4']);
  assert.deepEqual(showSession(emptyLayout(), 's1').panes, ['s1']);
});

test('a session is never in two panes, whatever is done', () => {
  let l = single('s1');
  l = splitLayout(l, 'row', 's2');
  for (const sid of ['s1', 's2', 's3', 's2', 's1']) {
    l = showSession(l, sid);
    assert.equal(new Set(l.panes).size, l.panes.length, `after showing ${sid}: ${l.panes}`);
  }
  assert.equal(splitLayout(single('s1'), 'row', 's1').panes.length, 1, 'cannot split with the same session');
});

test('splitting picks the most recent session that is not shown, or asks for a new one', () => {
  assert.equal(splitPick(single('s1'), ['s1', 's2', 's3']), 's3');
  assert.equal(splitPick(single('s3'), ['s1', 's2', 's3']), 's2');
  assert.equal(splitPick(single('s1'), ['s1']), null, 'only one session: open a new one');
  const l = splitLayout(single('s1'), 'column', 's3');
  assert.deepEqual(l, { orientation: 'column', ratio: 0.5, panes: ['s1', 's3'], focused: 1 }, 'the new pane gets the focus');
});

test('splitting again only changes the arrangement; unsplit keeps the focused session and closes nothing', () => {
  const l = two('s1', 's2', 1, { ratio: 0.3 });
  assert.deepEqual(splitLayout(l, 'column', 's9'), { ...l, orientation: 'column' });
  assert.deepEqual(unsplit(l), { orientation: 'row', ratio: 0.3, panes: ['s2'], focused: 0 });
  assert.deepEqual(unsplit(two('s1', 's2', 0)).panes, ['s1']);
  const one = single('s1');
  assert.equal(unsplit(one), one);
});

test('closing the session of a pane: it shows the right neighbour that is not visible, else the left', () => {
  const order = ['s1', 's2', 's3', 's4'];
  assert.deepEqual(afterClose(two('s1', 's2'), 's1', order).panes, ['s3', 's2'], 's2 is visible, so the next free one is s3');
  assert.deepEqual(afterClose(two('s1', 's4'), 's4', order).panes, ['s1', 's3'], 'nothing to the right: the left one');
  assert.deepEqual(afterClose(two('s2', 's3'), 's2', order).panes, ['s4', 's3'], 'right neighbour that is free: s3 is visible, so s4');
  assert.deepEqual(afterClose(two('s2', 's4'), 's2', order).panes, ['s3', 's4']);
  assert.deepEqual(afterClose(two('s3', 's4'), 's3', order).panes, ['s2', 's4'], 'no free session to the right: the left');
  assert.equal(afterClose(two('s1', 's2', 1), 's2', order).focused, 1, 'the focus stays on the pane');
});

test('closing a session that is not in a pane changes nothing', () => {
  const l = two('s1', 's2');
  assert.equal(afterClose(l, 's3', ['s1', 's2', 's3']), l);
});

test('closing so that only one session is left undoes the split (nothing else dies)', () => {
  assert.deepEqual(afterClose(two('s1', 's2', 1), 's1', ['s1', 's2']), single('s2'));
  assert.deepEqual(afterClose(single('s1'), 's1', ['s1', 's2']), single('s2'));
  assert.deepEqual(afterClose(single('s1'), 's1', ['s1']).panes, [], 'the last one: the caller opens a fresh session');
  assert.deepEqual(afterClose(two('s1', 's2'), 's2', ['s1', 's2', 's3']).panes, ['s1', 's3']);
});

test('reconcile: drops sessions that are gone, undoes a split that lost a pane, keeps the focus valid', () => {
  assert.deepEqual(reconcile(two('s1', 's2', 1), ['s1', 's2'], null), two('s1', 's2', 1));
  const lost = reconcile(two('s1', 's2', 1), ['s1', 's3'], null);
  assert.deepEqual([lost.panes, lost.focused], [['s1'], 0]);
  assert.deepEqual(reconcile(two('s1', 's2'), ['s3', 's4'], 's4').panes, ['s4'], 'nothing left: the fallback');
  assert.deepEqual(reconcile(two('s1', 's2'), ['s3', 's4'], 'nope').panes, ['s3'], 'unknown fallback: the first one');
  assert.deepEqual(reconcile(emptyLayout(), ['s1', 's2'], 's2').panes, ['s2']);
  assert.deepEqual(reconcile(emptyLayout(), [], null).panes, []);
  assert.deepEqual(reconcile({ ...two('s1', 's1'), panes: ['s1', 's1'] }, ['s1'], null).panes, ['s1'], 'duplicates collapse');
});

test('reconcile keeps the user\'s arrangement when it has to start over', () => {
  const r = reconcile({ orientation: 'column', ratio: 0.3, panes: ['s9'], focused: 0 }, ['s1'], null);
  assert.deepEqual(r, { orientation: 'column', ratio: 0.3, panes: ['s1'], focused: 0 });
});

test('focusedSession', () => {
  assert.equal(focusedSession(two('s1', 's2', 1)), 's2');
  assert.equal(focusedSession(emptyLayout()), null);
  assert.equal(isSplit(two('s1', 's2')), true);
  assert.equal(isSplit(single('s1')), false);
});

test('saved layout round-trips; another boot or junk gives null', () => {
  const l = two('s2', 's5', 1, { orientation: 'column', ratio: 0.3333333 });
  const saved = serializeLayout(l, 77);
  assert.deepEqual(saved, { v: 1, boot: 77, orientation: 'column', ratio: 0.333, panes: ['s2', 's5'], focused: 1 });
  assert.deepEqual(parseLayout(JSON.parse(JSON.stringify(saved)), 77), { orientation: 'column', ratio: 0.333, panes: ['s2', 's5'], focused: 1 });
  assert.equal(parseLayout(saved, 78), null, 'the service restarted');
  assert.equal(parseLayout(null, 77), null);
  assert.equal(parseLayout({ ...saved, v: 2 }, 77), null);
  assert.equal(parseLayout({ ...saved, orientation: 'diagonal' }, 77), null);
  assert.equal(parseLayout({ ...saved, panes: ['s1', 's2', 's3'] }, 77), null, 'at most two panes');
  assert.equal(parseLayout({ ...saved, panes: [] }, 77), null);
  assert.equal(parseLayout({ ...saved, panes: ['s1', 's1'] }, 77), null, 'one session in two panes');
  assert.equal(parseLayout({ ...saved, panes: ['x1', 's2'] }, 77), null);
  assert.equal(parseLayout({ ...saved, focused: 5 }, 77).focused, 0, 'a bad focus falls back to the first pane');
  assert.equal(parseLayout({ ...saved, ratio: 7 }, 77).ratio, 0.9, 'an absurd ratio is pulled in (the panel clamps it again)');
  assert.equal(parseLayout({ ...saved, ratio: 'x' }, 77).ratio, 0.5);
});
