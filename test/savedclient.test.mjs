import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSavedClient, NOT_RESPONDING, withTimeout } from '../src/panel/savedclient.ts';

const item = { id: 'c0123456789ab', name: 'a', command: 'echo a', createdAt: 1, updatedAt: 1 };
const ok = (extra = {}) => ({ status: 200, json: { v: 1, persistent: true, commands: [item], bad: 0, ...extra } });
const never = () => new Promise(() => {});
const setup = (call, timeoutMs = 40) => {
  const state = { commands: [], persistent: false, loaded: false, bad: 0, error: null };
  const toasts = [];
  let changes = 0;
  const client = createSavedClient({ call, state, toast: (t) => toasts.push(t), changed: () => { changes++; }, timeoutMs });
  return { state, toasts, client, changes: () => changes };
};

test('savedclient: withTimeout: a promise that never settles is given up on; a fast one is untouched; a rejection passes through', async () => {
  await assert.rejects(withTimeout(never(), 20), /service not responding/);
  assert.equal(await withTimeout(Promise.resolve(5), 20), 5);
  await assert.rejects(withTimeout(Promise.reject(new Error('boom')), 20), /boom/);
});

test('savedclient: a hung service: save answers "service not responding" after the limit (the button can be enabled again), nothing is applied', async () => {
  const { client, state, toasts } = setup(never);
  const t0 = Date.now();
  const r = await client.save(undefined, 'a', 'echo a');
  assert.deepEqual(r, { ok: false, error: NOT_RESPONDING });
  assert.ok(Date.now() - t0 < 1500);
  assert.deepEqual(state.commands, []);
  assert.deepEqual(toasts, []);
});

test('savedclient: a hung service: load sets a visible error and marks the list as loaded; delete says it could not', async () => {
  const { client, state, toasts, changes } = setup(never);
  await client.load();
  assert.equal(state.loaded, true);
  assert.match(state.error, /not responding/);
  assert.ok(changes() >= 1, 'the palette is redrawn to show it');
  assert.equal(await client.del('c0123456789ab'), true);
  assert.match(toasts.at(-1), /Could not delete: service not responding/);
});

test('savedclient: a service that answers late does not matter once given up; later calls work again', async () => {
  let n = 0;
  const { client, state } = setup(() => (++n === 1 ? new Promise((r) => setTimeout(() => r(ok()), 120)) : Promise.resolve(ok())), 30);
  assert.equal((await client.save(undefined, 'a', 'echo a')).error, NOT_RESPONDING);
  await new Promise((r) => setTimeout(r, 200)); // the late answer arrives and is ignored
  assert.deepEqual(state.commands, []);
  const r = await client.save(undefined, 'a', 'echo a');
  assert.equal(r.ok, true);
  assert.equal(state.commands.length, 1);
});

test('savedclient: normal answers: save applies the list, errors keep the service\'s message, an unreadable answer is an error, a throwing call is "can\'t reach"', async () => {
  const a = setup(() => Promise.resolve(ok({ persisted: true, item })));
  assert.deepEqual(await a.client.save(undefined, 'a', 'echo a'), { ok: true, persisted: true });
  assert.equal(a.state.commands.length, 1);
  assert.deepEqual(a.toasts, ['Saved']);
  const b = setup(() => Promise.resolve({ status: 409, json: { error: 'at most 200 saved commands: delete one first' } }));
  assert.match((await b.client.save(undefined, 'a', 'b')).error, /at most 200/);
  const c = setup(() => Promise.resolve({ status: 200, json: { nonsense: true } }));
  assert.equal((await c.client.save(undefined, 'a', 'b')).ok, false);
  await c.client.load();
  assert.match(c.state.error, /Could not read/);
  const d = setup(() => Promise.reject(new Error('down')));
  assert.equal((await d.client.save(undefined, 'a', 'b')).error, 'Can’t reach the service');
  const e = setup(() => Promise.resolve(ok({ persisted: false, persistent: false })));
  await e.client.save(undefined, 'a', 'b');
  assert.match(e.toasts[0], /memory only/);
});

test('savedclient: delete: 200 applies, 404 reloads (already gone), other errors are false', async () => {
  const calls = [];
  const a = setup((m, p) => { calls.push(`${m} ${p}`); return Promise.resolve(p === '/saved/delete' ? { status: 404, json: { error: 'x' } } : ok({ commands: [] })); });
  assert.equal(await a.client.del('c0123456789ab'), true);
  assert.deepEqual(calls, ['POST /saved/delete', 'GET /saved']);
  const b = setup(() => Promise.resolve({ status: 500, json: {} }));
  assert.equal(await b.client.del('c0123456789ab'), false);
});

test('savedclient: the Save button comes back after a failure (static check of the form)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/panel/savedui.ts', import.meta.url), 'utf8');
  const at = src.indexOf('const r = await d.save(');
  const after = src.slice(at, at + 700);
  assert.ok(after.includes('f.busy = false') && after.includes('check()') && after.includes("'Save changes' : 'Save'"), 'busy is cleared, the label restored and the state re-checked on an error');
  assert.ok(src.includes('save.disabled = !c.ok || tooMany || f.busy'));
});
