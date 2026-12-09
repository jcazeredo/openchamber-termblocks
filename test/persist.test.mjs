import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { canExplain } from '../src/core/compose.ts';
import {
  capBlocks, CMD_STORE_MAX, ID_MARGIN, INTERRUPTED_EXIT, interruptBlock, isStoreFile, META_FILE, parseMeta, parseSession, planRestore,
  serializeMeta, serializeSession, sessionFile, sessionIdOfFile, OVERFLOW_MAX,
} from '../src/core/persist.ts';
import { capsFor, needsReattach, tabState } from '../src/core/sessions.ts';
import { openStore } from '../src/service/store.ts';

const blk = (id, o = {}) => ({
  id, cmd: `cmd ${id}`, cwd: '/tmp', state: 'done', exit: 0, startedAt: 1000 + id, endedAt: 2000 + id, out: `out ${id}`, truncated: false, fullscreen: false, ...o,
});
const live = (o = {}) => ({ id: 's1', shellName: 'zsh', cwd: '/tmp', nextId: 4, ran: true, blocks: [blk(1), blk(2), blk(3)], ...o });
const saved = (o = {}) => parseSession(serializeSession(live(o), 1, 5000));

// ---- pure: serialize / parse ------------------------------------------------------------------------------------------

test('a session round-trips; the live shell state and busy are not part of it', () => {
  const text = serializeSession(live(), 1, 5000);
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['blocks', 'cwd', 'id', 'nextId', 'ran', 'savedAt', 'shell', 'v']);
  const back = parseSession(text);
  assert.deepEqual([back.id, back.shell, back.cwd, back.nextId, back.ran, back.savedAt], ['s1', 'zsh', '/tmp', 4, true, 5000]);
  assert.deepEqual(back.blocks.map((b) => [b.id, b.cmd, b.out, b.exit]), [[1, 'cmd 1', 'out 1', 0], [2, 'cmd 2', 'out 2', 0], [3, 'cmd 3', 'out 3', 0]]);
});

test('meta round-trips', () => {
  const m = parseMeta(serializeMeta({ store: 7, seq: 5, order: ['s2', 's1'], initial: 's2', savedAt: 9 }));
  assert.deepEqual(m, { v: 1, store: 7, seq: 5, order: ['s2', 's1'], initial: 's2', savedAt: 9 });
});

test('file names: only ours are recognised', () => {
  assert.equal(sessionFile('s12'), 'session-s12.json');
  assert.equal(sessionIdOfFile('session-s12.json'), 's12');
  for (const bad of ['session-x1.json', 'session-s1.json.bad', 'session-s1.json.tmp', '../session-s1.json', 'config.json']) assert.equal(sessionIdOfFile(bad), null, bad);
  assert.ok(isStoreFile(META_FILE) && isStoreFile('session-s3.json') && !isStoreFile('meta.json.bad'));
});

test('corrupt, truncated, wrong-version or foreign files give null, never an exception', () => {
  const good = serializeSession(live(), 1, 1);
  for (const text of ['', '{', good.slice(0, good.length >> 1), 'null', '[]', '"x"', '{"v":2,"id":"s1","shell":"zsh","cwd":"/","nextId":1,"blocks":[]}',
    '{"v":1,"id":"../x","shell":"zsh","cwd":"/","nextId":1,"blocks":[]}', '{"v":1,"id":"s1","shell":"fish","cwd":"/","nextId":1,"blocks":[]}',
    '{"v":1,"id":"s1","shell":"zsh","cwd":"/","nextId":0,"blocks":[]}', '{"v":1,"id":"s1","shell":"zsh","cwd":"/","nextId":1,"blocks":{}}', '\u0000\u0001garbage']) {
    assert.equal(parseSession(text), null, JSON.stringify(text.slice(0, 40)));
  }
  for (const text of ['', '{', '{"v":9}', '{"v":1,"store":"x","seq":1,"order":[]}', '{"v":1,"store":1,"seq":-1,"order":[]}']) assert.equal(parseMeta(text), null);
});

test('a bad block inside a good file is dropped alone; ids at or past nextId and duplicates are dropped too', () => {
  const doc = { v: 1, id: 's1', shell: 'bash', cwd: '/', nextId: 5, ran: true, savedAt: 1, blocks: [blk(1), { id: 'x' }, null, blk(2, { state: 'weird' }), blk(2), blk(2), blk(5), blk(9), blk(3, { out: 7 })] };
  assert.deepEqual(parseSession(JSON.stringify(doc)).blocks.map((b) => b.id), [1, 2]);
});

test('meta: junk in the order list is filtered, duplicates collapse', () => {
  const m = parseMeta(JSON.stringify({ v: 1, store: 1, seq: 3, order: ['s1', 'x', 's1', 3, 's2'], initial: 'bad' }));
  assert.deepEqual([m.order, m.initial], [['s1', 's2'], null]);
});

// ---- caps ---------------------------------------------------------------------------------------------------------------

test('caps: text above the per-block ceiling is cut and flagged; the oldest blocks go first; the newest stays', () => {
  const caps = { blocks: 3, chars: 100, blockChars: 40 };
  const out = capBlocks([blk(1, { out: 'a'.repeat(50) }), blk(2, { out: 'b'.repeat(40) }), blk(3, { out: 'c'.repeat(40) }), blk(4, { out: 'd'.repeat(10) })], caps);
  assert.deepEqual(out.map((b) => b.id), [2, 3, 4], 'after the cut: 4 blocks > 3 and 130 chars > 100: only the oldest goes, then 90 chars and 3 blocks fit');
  assert.deepEqual(capBlocks(out, { blocks: 2, chars: 100, blockChars: 40 }).map((b) => b.id), [3, 4]);
  assert.ok(out.every((b) => b.out.length <= 40));
  assert.equal(capBlocks([blk(1, { out: 'x'.repeat(500) })], { blocks: 1, chars: 10, blockChars: 10 })[0].out.length, 10, 'the last block stays, cut');
  assert.equal(capBlocks([blk(1, { out: 'x'.repeat(500) })], { blocks: 1, chars: 10, blockChars: 10 })[0].truncated, true);
});

test('what is saved respects the caps for the number of open tabs, and a huge command is cut', () => {
  const many = Array.from({ length: 300 }, (_, i) => blk(i + 1));
  const one = parseSession(serializeSession(live({ blocks: many, nextId: 301 }), 1, 1));
  assert.equal(one.blocks.length, capsFor(1).blocks);
  const eight = parseSession(serializeSession(live({ blocks: many, nextId: 301 }), 8, 1));
  assert.equal(eight.blocks.length, capsFor(8).blocks, '25 blocks with 8 tabs');
  assert.equal(eight.blocks.at(-1).id, 300, 'the newest ones are kept');
  const big = parseSession(serializeSession(live({ blocks: [blk(1, { cmd: 'x'.repeat(500_000) })], nextId: 2 }), 1, 1));
  assert.equal(big.blocks[0].cmd.length, CMD_STORE_MAX);
  const heavy = parseSession(serializeSession(live({ blocks: [blk(1, { out: 'y'.repeat(900_000) }), blk(2, { out: 'z'.repeat(900_000) })], nextId: 3 }), 8, 1));
  assert.ok(heavy.blocks.every((b) => b.out.length <= capsFor(8).blockChars));
});

// ---- interrupted -------------------------------------------------------------------------------------------------------

test('a block that was running or waiting comes back finished, exit 130, flagged interrupted; finished ones are untouched', () => {
  const run = interruptBlock(blk(1, { state: 'running', exit: null, endedAt: null, startedAt: 100 }), 5000);
  assert.deepEqual([run.state, run.exit, run.interrupted, run.endedAt, run.out], ['done', INTERRUPTED_EXIT, true, 5000, 'out 1']);
  const pend = interruptBlock(blk(2, { state: 'pending', exit: null, endedAt: null, startedAt: 9000 }), 5000);
  assert.equal(pend.endedAt, 9000, 'never ends before it started');
  const done = blk(3);
  assert.equal(interruptBlock(done, 5000), done);
});

test('an interrupted block is not a failure to explain and does not turn the tab red; a real failure still does', () => {
  assert.equal(canExplain({ state: 'done', exit: 130, interrupted: true }), false);
  assert.equal(canExplain({ state: 'done', exit: 1, interrupted: true }), false);
  assert.equal(canExplain({ state: 'done', exit: 1 }), true);
  assert.deepEqual(tabState([{ state: 'done', exit: 0 }, { state: 'done', exit: 130, interrupted: true }]), { busy: false, failed: false });
  assert.deepEqual(tabState([{ state: 'done', exit: 130 }]), { busy: false, failed: true }, 'a real Ctrl-C is as before');
});

// ---- restore plan ------------------------------------------------------------------------------------------------------

const file = (id, o = {}) => parseSession(serializeSession(live({ id, ...o }), 1, 5000));

test('restore: tab order from meta, ids continue past everything, running blocks interrupted, last cwd kept', () => {
  const found = new Map([['s1', file('s1')], ['s2', file('s2', { cwd: '/usr', nextId: 3, blocks: [blk(1), blk(2, { state: 'running', exit: null, endedAt: null })] })], ['s3', file('s3', { blocks: [], nextId: 1, ran: false })]]);
  const meta = parseMeta(serializeMeta({ store: 42, seq: 4, order: ['s3', 's1', 's2'], initial: 's2', savedAt: 1 }));
  const plan = planRestore(meta, found);
  assert.deepEqual(plan.order, ['s3', 's1', 's2']);
  assert.deepEqual([plan.initial, plan.seq, plan.store, plan.ignored], ['s2', 4, 42, 0]);
  const s2 = plan.sessions.find((s) => s.id === 's2');
  assert.equal(s2.cwd, '/usr');
  assert.equal(s2.nextId, 3 + ID_MARGIN, 'block ids continue past the saved ones, with a margin');
  assert.deepEqual([s2.blocks[1].state, s2.blocks[1].interrupted, s2.interrupted], ['done', true, 1]);
  assert.equal(plan.sessions.find((s) => s.id === 's3').ran, false, 'a tab nobody used stays unused');
});

test('restore: without meta the order is by id; a meta that lists a missing tab skips it; session ids never go back', () => {
  const found = new Map([['s10', file('s10')], ['s2', file('s2')]]);
  assert.deepEqual(planRestore(null, found).order, ['s2', 's10']);
  const plan = planRestore(parseMeta(serializeMeta({ store: 1, seq: 12, order: ['s7', 's2'], initial: 's7', savedAt: 1 })), found);
  assert.deepEqual(plan.order, ['s2', 's10'], 'room for it, and it is not in the overflow: s10 (not in the meta) is adopted, after the listed ones');
  assert.deepEqual([plan.ignoredIds, plan.adopted], [[], ['s10']]);
  assert.equal(plan.initial, 's2', 'the initial tab was not found: the first one');
  assert.equal(plan.seq, 12);
  assert.equal(planRestore(null, new Map()).initial, null);
});

test('restore: more than 8 tabs: the first 8 come back, the rest is ignored (counted), ids still never reused', () => {
  const found = new Map(Array.from({ length: 11 }, (_, i) => [`s${i + 1}`, file(`s${i + 1}`)]));
  const plan = planRestore(null, found);
  assert.equal(plan.sessions.length, 8);
  assert.equal(plan.ignored, 3);
  assert.deepEqual(plan.ignoredIds, ['s9', 's10', 's11']);
  assert.equal(plan.seq, 11);
});

test('restore: a tab whose file reached the disk but whose meta.json update did not (a crash between the two writes) comes back', () => {
  const found = new Map([['s1', file('s1')], ['s2', file('s2')], ['s3', file('s3')]]);
  const meta = parseMeta(serializeMeta({ store: 1, seq: 2, order: ['s1', 's2'], initial: 's1', savedAt: 1 })); // written before s3 was opened
  const plan = planRestore(meta, found);
  assert.deepEqual(plan.order, ['s1', 's2', 's3']);
  assert.deepEqual([plan.adopted, plan.ignored, plan.ignoredIds], [['s3'], 0, []], 'adopted, and not reported as an excess');
  assert.equal(plan.seq, 3, 'the id counter moves past it');
});

// What the service does around a restore: it writes a meta.json from the plan (the tabs that are open + the overflow), the owner closes
// some tabs (their files go away and the meta lists the rest), and the service starts again.
const filesOf = (n) => new Map(Array.from({ length: n }, (_, i) => [`s${i + 1}`, file(`s${i + 1}`)]));
const metaAfter = (plan, closed = [], extra = {}) => parseMeta(serializeMeta({ store: 1, seq: plan.seq, order: plan.order.filter((id) => !closed.includes(id)), initial: null, savedAt: 1, overflow: plan.overflow, ...extra }));
const restartAfterClosing = (found, plan, closed) => { for (const id of closed) found.delete(id); return planRestore(metaAfter(plan, closed), found); };

test('overflow, regression 1: 9 valid files, the meta lists 8; closing one tab and restarting does NOT bring the 9th back', () => {
  const found = filesOf(9);
  const meta0 = parseMeta(serializeMeta({ store: 1, seq: 9, order: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'], initial: 's1', savedAt: 1 }));
  const p1 = planRestore(meta0, found);
  assert.deepEqual([p1.order.length, p1.ignoredIds, p1.overflow, p1.newlyIgnored], [8, ['s9'], ['s9'], 1]);
  const p2 = restartAfterClosing(found, p1, ['s2']);
  assert.deepEqual(p2.order, ['s1', 's3', 's4', 's5', 's6', 's7', 's8'], 'seven tabs, room for one more, and still no s9');
  assert.deepEqual([p2.adopted, p2.ignoredIds, p2.newlyIgnored], [[], ['s9'], 0], 'it is the same old overflow: not reported again');
  const p3 = restartAfterClosing(found, p2, ['s1', 's3', 's4']);
  assert.ok(!p3.order.includes('s9') && p3.adopted.length === 0, 'not after many more closings either');
});

test('overflow, regression 2: 10 files, no meta; 8 restored, 2 overflow; closing two tabs does not bring them back', () => {
  const found = filesOf(10);
  const p1 = planRestore(null, found);
  assert.deepEqual([p1.order, p1.overflow, p1.newlyIgnored], [['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'], ['s9', 's10'], 2]);
  const p2 = restartAfterClosing(found, p1, ['s2', 's5']);
  assert.deepEqual([p2.order, p2.ignoredIds, p2.adopted], [['s1', 's3', 's4', 's6', 's7', 's8'], ['s9', 's10'], []]);
});

test('overflow, regression 3: 9 files and no meta.json; closing one tab does not bring the 9th back', () => {
  const found = filesOf(9);
  const p1 = planRestore(null, found);
  assert.deepEqual([p1.order.length, p1.overflow], [8, ['s9']]);
  const p2 = restartAfterClosing(found, p1, ['s4']);
  assert.deepEqual([p2.order.includes('s9'), p2.ignoredIds, p2.adopted], [false, ['s9'], []]);
});

test('overflow: a real crash (the new tab\'s file is on disk, the meta.json update is not) still adopts it; it is not in the overflow', () => {
  const found = filesOf(3);
  const meta = parseMeta(serializeMeta({ store: 1, seq: 2, order: ['s1', 's2'], initial: 's1', savedAt: 1 })); // no overflow field at all
  const plan = planRestore(meta, found);
  assert.deepEqual([plan.order, plan.adopted, plan.overflow, plan.ignored], [['s1', 's2', 's3'], ['s3'], [], 0]);
  // and with an overflow already recorded, a different unlisted file is still a crash survivor
  const found2 = filesOf(11);
  const m2 = parseMeta(serializeMeta({ store: 1, seq: 10, order: ['s1', 's2', 's3', 's4', 's5', 's6', 's7'], initial: 's1', savedAt: 1, overflow: ['s9', 's10'] }));
  const p2 = planRestore(m2, found2);
  assert.deepEqual([p2.adopted, p2.order.length, p2.ignoredIds], [['s8'], 8, ['s9', 's10', 's11']], 's8 fits and is adopted; s11 (new, no room) joins the overflow');
  assert.equal(p2.newlyIgnored, 1);
});

test('overflow: ids of overflow files that are gone are forgotten; the id counter still covers them (never reused)', () => {
  const found = filesOf(9);
  const meta = parseMeta(serializeMeta({ store: 1, seq: 12, order: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'], initial: 's1', savedAt: 1, overflow: ['s9', 's12', 's40'] }));
  const plan = planRestore(meta, found);
  assert.deepEqual(plan.overflow, ['s9'], 's12 and s40 have no file any more');
  assert.equal(plan.seq, 12, 'the meta kept counting past them');
  const only = planRestore(parseMeta(serializeMeta({ store: 1, seq: 3, order: ['s1'], initial: 's1', savedAt: 1 })), filesOf(1));
  assert.equal(only.seq, 3);
  const p = planRestore(null, new Map([['s20', file('s20')], ['s9', file('s9')]]));
  assert.equal(p.seq, 20, 'also without a meta: past the highest id on disk');
});

test('overflow in meta.json: absent, wrong type, junk, duplicates and huge lists are all tolerated and cut', () => {
  const meta = (o) => parseMeta(JSON.stringify({ v: 1, store: 1, seq: 3, order: ['s1'], ...o }));
  assert.equal(meta({}).overflow, undefined, 'older meta.json files have no such field');
  for (const bad of ['s9', 7, null, {}, true]) assert.equal(meta({ overflow: bad }).overflow, undefined, JSON.stringify(bad));
  assert.deepEqual(meta({ overflow: ['s9', 'x', 3, 's9', '../s1', 's10', null, 's7777777'] }).overflow, ['s9', 's10']);
  const huge = Array.from({ length: 5000 }, (_, i) => `s${i + 1}`);
  assert.equal(meta({ overflow: huge }).overflow.length, OVERFLOW_MAX);
  assert.deepEqual(parseMeta(serializeMeta({ store: 1, seq: 9, order: ['s1'], initial: 's1', savedAt: 1, overflow: ['s9'] })).overflow, ['s9'], 'round trip');
  assert.ok(!('overflow' in JSON.parse(serializeMeta({ store: 1, seq: 9, order: ['s1'], initial: null, savedAt: 1, overflow: [] }))), 'an empty list is not written');
  // and the plan with such junk does not throw
  assert.doesNotThrow(() => planRestore(meta({ overflow: ['s9', 'x', 3] }), filesOf(2)));
});

test('hardening: seq, nextId and ids must be sane (safe, finite, bounded); out of range = the file is not ours', () => {
  const sess = (o) => JSON.stringify({ v: 1, id: 's1', shell: 'zsh', cwd: '/', nextId: 5, ran: true, savedAt: 1, blocks: [blk(1)], ...o });
  assert.ok(parseSession(sess({ nextId: 1_000_000_000 })));
  for (const nextId of [1_000_000_001, 2 ** 53, 1e300, -1, 1.5, '5', null]) assert.equal(parseSession(sess({ nextId })), null, String(nextId));
  assert.equal(parseSession(sess({ blocks: [blk(1), blk(2_000_000_000)], nextId: 3 })).blocks.length, 1, 'an absurd block id is dropped alone');
  const meta = (o) => JSON.stringify({ v: 1, store: 1, seq: 3, order: ['s1'], ...o });
  assert.ok(parseMeta(meta({ seq: 999_999 })));
  for (const seq of [1_000_000, 2 ** 53, 1e300, -1, 0.5, 'x']) assert.equal(parseMeta(meta({ seq })), null, String(seq));
  for (const store of [1e300, 2 ** 53, 'x', 1.5]) assert.equal(parseMeta(meta({ store })), null, String(store));
});

test('hardening: a command and a folder are cut when loaded, never in the middle of an emoji', () => {
  const longCmd = `${'a'.repeat(CMD_STORE_MAX - 1)}🙂🙂`;
  const doc = { v: 1, id: 's1', shell: 'zsh', cwd: `${'/d'.repeat(5000)}🙂`, nextId: 5, ran: true, savedAt: 1, blocks: [blk(1, { cmd: longCmd, cwd: `${'x'.repeat(4095)}🙂` })] };
  const back = parseSession(JSON.stringify(doc));
  const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  assert.ok(back.cwd.length <= 4096 && !LONE.test(back.cwd));
  assert.ok(back.blocks[0].cmd.length <= CMD_STORE_MAX && !LONE.test(back.blocks[0].cmd), 'the command was cut at a safe point');
  assert.ok(back.blocks[0].cwd.length <= 4096 && !LONE.test(back.blocks[0].cwd));
  assert.equal(back.blocks[0].cmd.length, CMD_STORE_MAX - 1, 'one unit shorter rather than half an emoji');
});

test('restore: the caps are those of the number of tabs that remain', () => {
  const many = Array.from({ length: 150 }, (_, i) => blk(i + 1));
  const found = new Map([['s1', file('s1', { blocks: many, nextId: 151 })], ['s2', file('s2', { blocks: many, nextId: 151 })]]);
  const plan = planRestore(null, found);
  assert.ok(plan.sessions.every((s) => s.blocks.length === capsFor(2).blocks));
});

test('reattach: also when tabs restored from disk have no shell yet', () => {
  assert.equal(needsReattach({ boot: 1, count: 2, idle: true }, { known: true, boot: 1 }), true);
  assert.equal(needsReattach({ boot: 1, count: 2, idle: false }, { known: true, boot: 1 }), false);
  assert.equal(needsReattach({ boot: 1, count: 2 }, { known: true, boot: 1 }), false, 'old callers');
});

// ---- the files: atomic writes, permissions, crash, corrupt files --------------------------------------------------------

const tmp = () => mkdtempSync(join(tmpdir(), 'termblocks-persist-test-'));
const open = (dir, produce, extra = {}) => openStore(join(dir, 'state'), { produce, debounceMs: 5, ...extra });
const mode = (p) => statSync(p).mode & 0o777;

test('store: directory 0700, files 0600, nothing but our files, written asynchronously and atomically', async () => {
  const dir = tmp();
  const st = open(dir, (n) => `content of ${n}`);
  assert.equal(mode(join(dir, 'state')), 0o700);
  st.mark('meta.json');
  st.mark('session-s1.json');
  assert.ok(!existsSync(join(dir, 'state', 'meta.json')), 'mark() does not write on the caller\'s path');
  await st.flush(2000);
  assert.deepEqual(readdirSync(join(dir, 'state')).sort(), ['meta.json', 'session-s1.json']);
  assert.equal(mode(join(dir, 'state', 'meta.json')), 0o600);
  assert.equal(readFileSync(join(dir, 'state', 'session-s1.json'), 'utf8'), 'content of session-s1.json');
  assert.equal(st.stats().writes, 2);
});

test('store: an existing directory with loose permissions is tightened', () => {
  const dir = tmp();
  const st1 = open(dir, () => 'x');
  assert.ok(st1);
  const st2 = openStore(join(dir, 'state'), { produce: () => 'x' });
  assert.equal(mode(join(dir, 'state')), 0o700);
  assert.ok(st2);
});

test('store: many changes in a burst are one write of the latest text (a throttle, not a write per chunk of output)', async () => {
  const dir = tmp();
  let n = 0;
  const st = open(dir, () => `v${n}`, { debounceMs: 50 });
  for (n = 1; n <= 500; n++) st.mark('meta.json');
  await st.flush(2000);
  assert.equal(readFileSync(join(dir, 'state', 'meta.json'), 'utf8'), 'v501');
  assert.equal(st.stats().writes, 1);
});

test('store: a crash between the temp file and the rename leaves the old file intact (and the next start cleans the temp)', async () => {
  const dir = tmp();
  let text = 'OLD complete content';
  const st = open(dir, () => text);
  st.mark('meta.json');
  await st.flush(2000);
  const target = join(dir, 'state', 'meta.json');
  // a "process" that dies right before the rename: the temp file is complete, the target was never touched
  const crashing = open(dir, () => 'NEW content', { fs: { open: (p, f, m) => fsp.open(p, f, m), unlink: () => Promise.reject(new Error('killed')), rename: () => Promise.reject(new Error('killed')) } });
  crashing.mark('meta.json');
  await crashing.flush(2000);
  assert.equal(readFileSync(target, 'utf8'), 'OLD complete content', 'the target is untouched');
  assert.ok(readdirSync(join(dir, 'state')).some((n) => n.endsWith('.tmp')), 'the dead process left its temp file');
  assert.ok(crashing.stats().errors >= 1);
  const next = open(dir, () => text);
  const files = next.load();
  assert.deepEqual([...files.keys()], ['meta.json'], 'only our file is loaded');
  assert.ok(!readdirSync(join(dir, 'state')).some((n) => n.endsWith('.tmp')), 'stale temp files are removed at start');
  void text;
});

test('store: a failed write is retried later, not in a tight loop, and the old file stays', async () => {
  const dir = tmp();
  let failing = true;
  const st = open(dir, () => 'data', { fs: { open: (p, f, m) => (failing ? Promise.reject(new Error('disk full')) : fsp.open(p, f, m)), rename: (a, b) => fsp.rename(a, b), unlink: (p) => fsp.unlink(p) } });
  st.mark('meta.json');
  await st.flush(2000);
  assert.equal(st.stats().errors, 1);
  assert.ok(!existsSync(join(dir, 'state', 'meta.json')));
  failing = false;
  await new Promise((r) => setTimeout(r, 60));
  await st.flush(2000);
  assert.equal(readFileSync(join(dir, 'state', 'meta.json'), 'utf8'), 'data');
});

test('store: remove() deletes the file and a write that was waiting is not resurrected', async () => {
  const dir = tmp();
  const st = open(dir, () => 'data');
  st.mark('session-s1.json');
  await st.flush(2000);
  assert.ok(existsSync(join(dir, 'state', 'session-s1.json')));
  st.mark('session-s1.json');
  st.remove('session-s1.json');
  await st.flush(2000);
  assert.ok(!existsSync(join(dir, 'state', 'session-s1.json')));
});

test('store: a producer that returns null (the tab was closed meanwhile) writes nothing; a throwing producer does not stop the others', async () => {
  const dir = tmp();
  const st = open(dir, (n) => { if (n === 'session-s1.json') return null; if (n === 'session-s2.json') throw new Error('boom'); return 'ok'; });
  for (const n of ['session-s1.json', 'session-s2.json', 'meta.json']) st.mark(n);
  await st.flush(2000);
  assert.deepEqual(readdirSync(join(dir, 'state')), ['meta.json']);
});

test('store: flush never waits longer than asked, even if the disk hangs', async () => {
  const dir = tmp();
  const hang = new Promise(() => {});
  const st = open(dir, () => 'x', { fs: { open: () => hang, rename: () => hang, unlink: () => hang } });
  st.mark('meta.json');
  const t0 = Date.now();
  await st.flush(150);
  // (the point is that it does not wait for the hung disk, which would be forever; a loaded machine may add a second or two)
  assert.ok(Date.now() - t0 < 5000, `flush(150) took ${Date.now() - t0} ms`);
});

test('store: load ignores files that are not ours; a corrupt one is quarantined as .bad and not loaded again', () => {
  const dir = tmp();
  const st = open(dir, () => 'x');
  const d = join(dir, 'state');
  writeFileSync(join(d, 'session-s1.json'), '{"v":1,"truncat');
  writeFileSync(join(d, 'notes.txt'), 'not ours');
  writeFileSync(join(d, 'session-s2.json'), serializeSession(live({ id: 's2' }), 1, 1));
  const files = st.load();
  assert.deepEqual([...files.keys()].sort(), ['session-s1.json', 'session-s2.json']);
  assert.equal(parseSession(files.get('session-s1.json')), null);
  st.quarantine('session-s1.json');
  assert.ok(existsSync(join(d, 'session-s1.json.bad')) && !existsSync(join(d, 'session-s1.json')));
  assert.deepEqual([...st.load().keys()], ['session-s2.json'], 'the .bad file is not loaded again');
  assert.ok(existsSync(join(d, 'notes.txt')), 'files that are not ours are left alone');
});

test('store: an unusable directory means no store (memory only), not an error', () => {
  const dir = tmp();
  const blocker = join(dir, 'file');
  writeFileSync(blocker, 'x');
  assert.equal(openStore(join(blocker, 'state'), { produce: () => 'x' }), null);
});

test('privacy: persisting never logs what the output holds (the modules do not write to the console)', () => {
  for (const f of ['../src/core/persist.ts', '../src/service/store.ts']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/console\./.test(src), f);
  }
});

test('kill -9 at random moments in the middle of big writes (25 rounds): the file is always whole, the old content or the new', { timeout: 180_000 }, async () => {
  const dir = tmp();
  const d = join(dir, 'state');
  const big = (n) => JSON.stringify({ v: 1, n, pad: 'x'.repeat(40_000_000), end: 'complete' });
  // (a) A warm-up write that finishes whole and is timed: from now on a complete file always exists (a rename replaces it, nothing deletes
  //     it), and the kill window follows how long a write really takes on this machine right now (a busy disk makes it much longer than 120 ms).
  const warm = openStore(d, { produce: () => big(0), debounceMs: 0 });
  const t0 = Date.now();
  warm.mark('meta.json');
  await warm.flush(60_000);
  const writeMs = Date.now() - t0;
  assert.ok(existsSync(join(d, 'meta.json')), 'the warm-up write finished');
  const window = Math.max(120, writeMs); // (b)
  let leftovers = 0;
  for (let round = 0; round < 25; round++) {
    const child = spawn(process.execPath, [new URL('./fixtures/atomic-writer.mjs', import.meta.url).pathname, d], { stdio: ['ignore', 'pipe', 'inherit'] });
    const gone = new Promise((r) => child.once('exit', r));
    try {
      // (never wait forever for the child's "started": if the line is lost, go on after 4 s; the child is always killed below)
      await Promise.race([new Promise((r) => child.stdout.once('data', r)), new Promise((r) => setTimeout(r, 4000))]);
      await new Promise((r) => setTimeout(r, Math.floor(Math.random() * window)));
    } finally { child.kill('SIGKILL'); }
    await gone;
    // (c) The safety invariant, every round and without any slack: there IS a file, and it is whole (never half of one).
    assert.ok(existsSync(join(d, 'meta.json')), `round ${round}: the file is always there (a rename replaces it, nothing deletes it)`);
    const doc = JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8')); // a half-written file throws here
    assert.equal(doc.pad.length, 40_000_000, `round ${round}: whole file`);
    assert.equal(doc.end, 'complete');
    leftovers += readdirSync(d).filter((n) => n.endsWith('.tmp')).length;
  }
  // (d) Whether a kill landed in the middle of a write (it left a temp file) depends on the machine's speed: a warning, not a failure.
  if (leftovers === 0) console.warn(`kill -9 test: no kill landed mid-write in 25 rounds (a write took ${writeMs} ms here); the safety checks above still ran every round`);
  const next = openStore(d, { produce: () => 'x' });
  next.load();
  assert.ok(!readdirSync(d).some((n) => n.endsWith('.tmp')), 'the next start removes the dead process\'s temp files');
});

// ---- a FIFO (named pipe) in the place of a file must never block the service --------------------------------------------

const hasMkfifo = (() => { try { execFileSync('mkfifo', ['--help'], { stdio: 'ignore' }); return true; } catch (e) { return e.code !== 'ENOENT'; } })();
const probe = (mode, target) => {
  const r = spawnSync(process.execPath, [new URL('./fixtures/fifo-probe.mjs', import.meta.url).pathname, mode, target], { timeout: 8000, encoding: 'utf8' });
  assert.equal(r.error?.code, undefined, `the reader BLOCKED on the FIFO (killed after 8 s): ${r.error}`);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
/** A FIFO that has a process holding it open (read+write), so a reader would find "a writer" and wait for data. */
const heldFifo = (path) => {
  execFileSync('mkfifo', [path]);
  const holder = spawn('sh', ['-c', 'exec 3<>"$1"; exec sleep 30', 'sh', path], { stdio: 'ignore' });
  return { stop: () => holder.kill('SIGKILL'), ready: new Promise((r) => setTimeout(r, 300)) };
};

test('safefile: a FIFO without a writer is refused at once, not opened (it would wait for a writer forever)', { skip: !hasMkfifo }, () => {
  const dir = tmp();
  const fifo = join(dir, 'hist');
  execFileSync('mkfifo', [fifo]);
  const r = probe('regular', fifo);
  assert.deepEqual([r.ok, r.reason], [false, 'not a regular file']);
  assert.ok(r.ms < 1500);
});

test('safefile: a FIFO with a writer attached (nothing written) is refused at once, not read (it would wait for data forever)', { skip: !hasMkfifo }, async () => {
  const dir = tmp();
  const held = heldFifo(join(dir, 'hist'));
  try {
    await held.ready;
    const r = probe('regular', join(dir, 'hist'));
    assert.deepEqual([r.ok, r.reason], [false, 'not a regular file']);
  } finally { held.stop(); }
});

test('safefile: a symlink to a FIFO is refused too; a symlink to a regular file is followed; missing, directory, device', { skip: !hasMkfifo }, () => {
  const dir = tmp();
  execFileSync('mkfifo', [join(dir, 'fifo')]);
  execFileSync('ln', ['-s', join(dir, 'fifo'), join(dir, 'link-to-fifo')]);
  writeFileSync(join(dir, 'real'), 'ls\n');
  execFileSync('ln', ['-s', join(dir, 'real'), join(dir, 'link-to-real')]);
  assert.equal(probe('regular', join(dir, 'link-to-fifo')).reason, 'not a regular file');
  assert.deepEqual([probe('regular', join(dir, 'link-to-real')).ok, probe('regular', join(dir, 'nope')).reason, probe('regular', dir).reason, probe('regular', '/dev/zero').reason], [true, 'not found', 'not a regular file', 'not a regular file']);
});

test('safefile: reads only the END of a big regular file with pread (never more than asked), and says it was partial', async () => {
  const { readRegularFile } = await import('../src/service/safefile.ts');
  const dir = tmp();
  const f = join(dir, 'big');
  writeFileSync(f, `${'a'.repeat(5000)}END`);
  const r = readRegularFile(f, 100, true);
  assert.deepEqual([r.ok, r.size, r.partial, r.bytes.length, r.bytes.toString().endsWith('END')], [true, 5003, true, 100, true]);
  assert.deepEqual(readRegularFile(f, 100, false), { ok: false, reason: 'could not be read' }, 'without tail, too big is refused');
  const small = readRegularFile(f, 10_000);
  assert.deepEqual([small.ok, small.partial, small.bytes.length], [true, false, 5003]);
});

test('store: a session file that is a FIFO (also with a writer attached) does not block loading; it is reported unreadable', { skip: !hasMkfifo }, async () => {
  const dir = tmp();
  const d = join(dir, 'state');
  const st = open(dir, () => 'x');
  assert.ok(st);
  execFileSync('mkfifo', [join(d, 'session-s1.json')]);
  writeFileSync(join(d, 'session-s2.json'), serializeSession(live({ id: 's2' }), 1, 1));
  const a = probe('store', d);
  assert.deepEqual(a.names, ['session-s1.json', 'session-s2.json']);
  assert.deepEqual(a.empty, ['session-s1.json'], 'the FIFO is unreadable, the real file loads');
  const held = heldFifo(join(d, 'meta.json'));
  try { await held.ready; const b = probe('store', d); assert.ok(b.empty.includes('meta.json') && b.empty.includes('session-s1.json')); } finally { held.stop(); }
});

test('writeFileAtomic: a FIFO in the place of the target (with or without a writer attached) is replaced, never opened: it does not block', { skip: !hasMkfifo }, async () => {
  for (const held of [false, true]) {
    const dir = tmp();
    const target = join(dir, 'config.json');
    let h = null;
    if (held) h = heldFifo(target); else execFileSync('mkfifo', [target]);
    try {
      if (h) await h.ready;
      const r = probe('atomic', target);
      assert.deepEqual([r.regular, r.fifo, r.mode, r.content], [true, false, 0o600, '{"shell":"bash"}'], `held=${held}`);
      assert.deepEqual(readdirSync(dir).filter((n) => n.endsWith('.tmp')), [], 'no temp file left');
    } finally { h?.stop(); }
  }
});

test('writeFileAtomic: normal case, unique temp names (two writes at once), 0600, and a failure leaves the old file and no temp file', async () => {
  const { writeFileAtomic } = await import('../src/service/store.ts');
  const dir = tmp();
  await Promise.all([writeFileAtomic(dir, 'config.json', 'one'), writeFileAtomic(dir, 'config.json', 'two')]);
  assert.ok(['one', 'two'].includes(readFileSync(join(dir, 'config.json'), 'utf8')));
  assert.equal(mode(join(dir, 'config.json')), 0o600);
  const fs = { open: (p, f, m) => fsp.open(p, f, m), rename: () => Promise.reject(new Error('no space')), unlink: (p) => fsp.unlink(p) };
  await assert.rejects(writeFileAtomic(dir, 'config.json', 'three', fs), /no space/);
  assert.ok(['one', 'two'].includes(readFileSync(join(dir, 'config.json'), 'utf8')), 'the old content is intact');
  assert.deepEqual(readdirSync(dir).filter((n) => n.endsWith('.tmp')), []);
});

test('the service code has no blocking open of a path from the disk or the environment (a static audit of src/service)', () => {
  // Every read goes through readRegularFile (stat, O_NONBLOCK, fstat, pread); every write through writeFileAtomic (unique temp name +
  // rename). So none of these may appear: they open the target path, and a FIFO there would block the single-threaded service.
  const files = ['main.ts', 'store.ts', 'safefile.ts', 'stream.ts', 'complete.ts', 'gitstatus.ts', 'saved.ts'];
  for (const f of files) {
    const src = readFileSync(new URL(`../src/service/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    for (const bad of ['writeFileSync', 'appendFileSync', 'readFileSync', 'createWriteStream', 'createReadStream', 'copyFileSync', 'writeSync']) assert.ok(!src.includes(bad), `${f} uses ${bad}`);
    if (f !== 'safefile.ts') assert.ok(!/\bopenSync\(/.test(src), `${f} calls openSync`);
  }
  const safe = readFileSync(new URL('../src/service/safefile.ts', import.meta.url), 'utf8');
  assert.ok(safe.includes('O_NONBLOCK') && safe.includes('fstatSync'), 'the one reader opens non-blocking and re-checks the descriptor');
  const store = readFileSync(new URL('../src/service/store.ts', import.meta.url), 'utf8');
  assert.ok(store.includes("'wx'"), 'temp files are created with wx (a new name only)');
});
