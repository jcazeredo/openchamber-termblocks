import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BADGE_MAX, createNotifier, defaultNotifyPrefs, durationOf, formatDuration, noticeFor, parseNotifyPrefs, serializeNotifyPrefs, shortCommand, summaryNotice, worthNotifying,
} from '../src/core/notify.ts';

const fin = (over = {}) => ({ sessionId: 's1', blockId: 1, cmd: 'npm run build', exit: 0, startedAt: 1000, endedAt: 1000 + 12_000, ...over });
const P10 = { afterSec: 10 };

test('prefs: default 10 s, 0 = off, junk and out of range fall back to the default', () => {
  assert.deepEqual(defaultNotifyPrefs(), { afterSec: 10 });
  assert.deepEqual(parseNotifyPrefs({ v: 1, afterSec: 0 }), { afterSec: 0 });
  assert.deepEqual(parseNotifyPrefs({ v: 1, afterSec: 30 }), { afterSec: 30 });
  assert.deepEqual(parseNotifyPrefs({ v: 1, afterSec: 2.6 }), { afterSec: 3 });
  for (const bad of [undefined, null, 5, 'x', [], {}, { v: 2, afterSec: 5 }, { v: 1 }, { v: 1, afterSec: -1 }, { v: 1, afterSec: 1e9 }, { v: 1, afterSec: NaN }, { v: 1, afterSec: '5' }]) {
    assert.deepEqual(parseNotifyPrefs(bad), { afterSec: 10 }, JSON.stringify(bad));
  }
  assert.deepEqual(parseNotifyPrefs(serializeNotifyPrefs({ afterSec: 45 })), { afterSec: 45 });
});

test('worthNotifying: only MORE than the limit, finished, not restored, not cut short by a restart; failures count', () => {
  assert.equal(worthNotifying(fin(), P10), true);
  assert.equal(worthNotifying(fin({ endedAt: 1000 + 10_000 }), P10), false, 'exactly 10 s is not "more than 10 s"');
  assert.equal(worthNotifying(fin({ endedAt: 1000 + 10_001 }), P10), true);
  assert.equal(worthNotifying(fin({ endedAt: 1000 + 9000 }), P10), false);
  assert.equal(worthNotifying(fin({ exit: 1 }), P10), true, 'a failure is worth knowing');
  assert.equal(worthNotifying(fin({ exit: 130 }), P10), true, 'a Ctrl-C that took long: still told (you are not looking at the panel)');
  assert.equal(worthNotifying(fin({ interrupted: true, exit: 130 }), P10), false, 'restored from disk as "interrupted"');
  assert.equal(worthNotifying(fin({ aborted: true, exit: 130 }), P10), false, 'closed by a shell restart');
  assert.equal(worthNotifying(fin({ endedAt: null }), P10), false);
  assert.equal(worthNotifying(fin({ exit: null }), P10), false);
  assert.equal(worthNotifying(fin(), { afterSec: 0 }), false, 'off');
  assert.equal(worthNotifying(fin({ endedAt: 1000 + 1500 }), { afterSec: 1 }), true, 'a low limit');
  assert.equal(worthNotifying(fin({ startedAt: 5000, endedAt: 4000 }), P10), false, 'a clock that went back');
  assert.equal(durationOf(fin()), 12_000);
});

test('texts: short one-line command, ✓ / ✕ with the code, duration; no output, no escape sequences, safe cuts', () => {
  assert.equal(formatDuration(12_000), '12 s');
  assert.equal(formatDuration(59_400), '59 s');
  assert.equal(formatDuration(60_000), '1 min');
  assert.equal(formatDuration(125_000), '2 min 5 s');
  assert.equal(formatDuration(3_600_000), '1 h');
  assert.equal(formatDuration(3_900_000), '1 h 5 min');
  assert.equal(formatDuration(-5), '0 s');
  assert.deepEqual(noticeFor(fin()), { kind: 'success', message: '✓ npm run build · 12 s' });
  assert.deepEqual(noticeFor(fin({ exit: 2, cmd: 'make test' })), { kind: 'error', message: '✕ exit 2 · make test · 12 s' });
  const long = `echo ${'x'.repeat(200)}`;
  const s = shortCommand(long);
  assert.ok(s.length <= 60 && s.endsWith('…'), s);
  assert.equal(shortCommand('a'.repeat(60)), 'a'.repeat(60), 'exactly the size: not cut');
  assert.equal(shortCommand('ls\npwd'), 'ls …', 'several lines: the first, and a mark');
  assert.equal(shortCommand('  ls   -la \t /tmp  '), 'ls -la /tmp');
  assert.equal(shortCommand('\x1b[31mred\x1b[0m cmd\x07\x1b]0;title\x07 x'), 'red cmd x', 'no escape sequences');
  assert.equal(shortCommand(''), '');
  assert.equal(noticeFor(fin({ cmd: '' })).message, '✓ (command) · 12 s');
  // never half an emoji at the cut
  for (let n = 50; n < 70; n++) {
    const t = shortCommand(`${'a'.repeat(n)}😀😀😀😀`);
    assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(t), `lone half at n=${n}`);
    assert.ok(t.length <= 61);
  }
  assert.ok(!noticeFor(fin({ cmd: 'echo secret-token-123' })).message.includes('output'), 'only the command, never an output');
  assert.deepEqual(summaryNotice([fin(), fin({ blockId: 2 })]), { kind: 'success', message: '2 commands finished' });
  assert.deepEqual(summaryNotice([fin(), fin({ blockId: 2, exit: 1 }), fin({ blockId: 3, exit: 1 })]), { kind: 'error', message: '3 commands finished (2 failed)' });
});

// A fake clock and timer to drive the notifier.
const rig = (gapMs) => {
  const log = { toasts: [], badges: [] };
  let t = 100_000;
  let nextId = 1;
  const timers = new Map();
  const n = createNotifier({
    toast: (x) => log.toasts.push(x), badge: (c) => log.badges.push(c), now: () => t,
    setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: t + ms }); return id; },
    clearTimer: (id) => timers.delete(id), gapMs,
  });
  const advance = (ms) => { t += ms; for (const [id, x] of [...timers]) if (x.at <= t) { timers.delete(id); x.fn(); } };
  return { n, log, advance, timers: () => timers.size };
};

test('notifier: not in view -> one toast and the badge; in view or below the limit -> nothing', () => {
  const r = rig();
  assert.equal(r.n.finished(fin(), P10, true), 'seen');
  assert.equal(r.n.finished(fin({ endedAt: 1000 + 3000 }), P10, false), 'ignored');
  assert.equal(r.n.finished(fin({ interrupted: true }), P10, false), 'ignored');
  assert.deepEqual([r.log.toasts.length, r.log.badges.length, r.n.unseenCount()], [0, 0, 0]);
  assert.equal(r.n.finished(fin(), P10, false), 'notified');
  assert.deepEqual(r.log.toasts, [{ kind: 'success', message: '✓ npm run build · 12 s' }]);
  assert.deepEqual(r.log.badges, [1]);
  assert.equal(r.n.finished(fin(), { afterSec: 0 }, false), 'ignored', 'off');
});

test('notifier: grouping: at most one toast per 2 s, the rest is one summary; the badge counts them all', () => {
  const r = rig();
  r.n.finished(fin({ blockId: 1 }), P10, false);
  assert.equal(r.log.toasts.length, 1);
  r.advance(300);
  r.n.finished(fin({ blockId: 2 }), P10, false);
  r.advance(300);
  r.n.finished(fin({ blockId: 3, exit: 1 }), P10, false);
  r.advance(300);
  r.n.finished(fin({ blockId: 4, sessionId: 's2' }), P10, false);
  assert.equal(r.log.toasts.length, 1, 'still just the first one');
  assert.deepEqual(r.log.badges, [1, 2, 3, 4]);
  assert.equal(r.n.pendingCount(), 3);
  r.advance(1000); // 1.2 s after the first: too early
  assert.equal(r.log.toasts.length, 1);
  r.advance(900); // 2.1 s: the summary
  assert.deepEqual(r.log.toasts.at(-1), { kind: 'error', message: '3 commands finished (1 failed)' });
  assert.equal(r.log.toasts.length, 2);
  assert.equal(r.timers(), 0);
  // a single one that waited its turn is told on its own
  r.advance(100);
  r.n.finished(fin({ blockId: 9, cmd: 'sleep 20' }), P10, false);
  assert.equal(r.log.toasts.length, 2, 'too soon after the summary');
  r.advance(2000);
  assert.deepEqual(r.log.toasts.at(-1), { kind: 'success', message: '✓ sleep 20 · 12 s' });
  // and after a quiet time the next is immediate
  r.advance(5000);
  r.n.finished(fin({ blockId: 10 }), P10, false);
  assert.equal(r.log.toasts.length, 4);
  assert.ok(r.log.toasts.length <= 4 && r.log.badges.at(-1) === 6);
});

test('notifier: looking at the panel clears the badge and drops toasts that were waiting', () => {
  const r = rig();
  r.n.finished(fin({ blockId: 1 }), P10, false);
  r.n.finished(fin({ blockId: 2 }), P10, false);
  r.n.finished(fin({ blockId: 3 }), P10, false);
  assert.equal(r.n.unseenCount(), 3);
  assert.equal(r.n.pendingCount(), 2);
  r.n.seen(null);
  assert.deepEqual([r.n.unseenCount(), r.n.pendingCount(), r.timers(), r.log.badges.at(-1)], [0, 0, 0, null]);
  r.advance(5000);
  assert.equal(r.log.toasts.length, 1, 'the waiting summary never appears: you already saw the panel');
  r.n.seen(null);
  assert.equal(r.log.badges.filter((b) => b === null).length, 1, 'clearing twice tells the host once');
});

test('notifier: per tab: seeing one tab keeps what finished in another as unseen; closing a tab forgets its commands', () => {
  const r = rig();
  r.n.finished(fin({ sessionId: 's1', blockId: 1 }), P10, false);
  r.n.finished(fin({ sessionId: 's2', blockId: 1 }), P10, false);
  r.n.finished(fin({ sessionId: 's3', blockId: 1 }), P10, false);
  assert.equal(r.log.badges.at(-1), 3);
  r.n.seen(new Set(['s1']));
  assert.equal(r.n.unseenCount(), 2);
  assert.equal(r.log.badges.at(-1), 2);
  assert.equal(r.n.pendingCount(), 2, 'the summary still has the other two');
  r.n.forget('s2');
  assert.deepEqual([r.n.unseenCount(), r.n.pendingCount(), r.log.badges.at(-1)], [1, 1, 1]);
  r.advance(2500);
  assert.deepEqual(r.log.toasts.at(-1), { kind: 'success', message: '✓ npm run build · 12 s' }, 'one left: told as itself');
  r.n.seen(new Set(['s3']));
  assert.equal(r.log.badges.at(-1), null);
});

test('notifier: the same block is counted once even if reported twice; the host clearing the badge by itself is handled', () => {
  const r = rig();
  r.n.finished(fin(), P10, false);
  r.n.finished(fin(), P10, false);
  assert.equal(r.n.unseenCount(), 1);
  assert.equal(r.log.toasts.length, 1, 'and told once');
  assert.equal(r.n.pendingCount(), 0);
  assert.equal(r.log.badges.at(-1), 1);
  r.n.resetBadge(); // the host cleared it (the panel was opened)
  r.n.finished(fin({ blockId: 2 }), P10, false);
  assert.equal(r.log.badges.at(-1), 2, 'told again');
});

test('badge: never more than 999 (the host range), the count behind it keeps going, and it comes back down as commands are seen', () => {
  const r = rig();
  for (let i = 1; i <= 1200; i++) r.n.finished(fin({ blockId: i, sessionId: `s${i % 8}` }), P10, false);
  assert.equal(r.n.unseenCount(), 1200);
  assert.ok(r.log.badges.every((b) => b === null || (Number.isInteger(b) && b >= 1 && b <= BADGE_MAX)), 'every value given to the host is in 1..999');
  assert.equal(Math.max(...r.log.badges), 999);
  assert.equal(r.log.badges.at(-1), 999);
  assert.equal(r.log.badges.filter((b) => b === 999).length, 1, 'past 999 the host is not told again for each one');
  assert.equal(BADGE_MAX, 999);
  r.n.seen(new Set(['s1', 's2', 's3', 's4']));
  assert.equal(r.n.unseenCount(), 600);
  assert.equal(r.log.badges.at(-1), 600);
  r.n.seen(null);
  assert.equal(r.log.badges.at(-1), null);
});

test('toast text: a lone surrogate in the command never reaches the host (U+FFFD instead), also at the cut', () => {
  const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
  for (const cmd of ['echo \ud83d', 'echo \ude00 x', '\ud83d\ud83d', `${'a'.repeat(58)}\ud83d\ude00\ud83d`, `${'a'.repeat(59)}\ud83d`, 'x\ud800y\udc00z']) {
    const t = shortCommand(cmd);
    assert.ok(!LONE.test(t), JSON.stringify(t));
    assert.ok(!LONE.test(noticeFor(fin({ cmd })).message));
  }
  assert.equal(shortCommand('echo \ud83d'), 'echo \ufffd');
  assert.equal(shortCommand('a\ud83d\ude00b'), 'a\ud83d\ude00b', 'a good pair is kept');
});
