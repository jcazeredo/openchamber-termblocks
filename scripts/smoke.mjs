// End-to-end check of the built service, no OpenChamber needed:
//   node scripts/smoke.mjs [zsh|bash]
// Starts service/main.js the way OpenChamber does (port + bearer token in env), drives it over HTTP.

import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isStoreFile, META_FILE, parseMeta, parseSession } from '../src/core/persist.ts';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shell = process.argv[2] === 'bash' ? 'bash' : 'zsh';
const free = () => new Promise((resolve) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const port = await free();
const token = 'smoke-token';
const svc = spawn(process.execPath, [join(root, 'service/main.js')], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: token, OPENCHAMBER_SERVICE_DATA_DIR: mkdtempSync(join(tmpdir(), 'termblocks-smoke-')) },
  stdio: ['ignore', 'inherit', 'inherit'],
});
const call = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 15000) => {
  const t = Date.now();
  while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(100); }
  throw new Error(`timeout waiting for ${what}`);
};
const ran = async (cmd) => {
  const r = await call('POST', '/run', { cmd });
  assert.equal(r.status, 200, `run ${JSON.stringify(cmd)} -> ${JSON.stringify(r.json)}`);
  return until(`block ${r.json.id}`, async () => {
    const o = (await call('GET', `/out?id=${r.json.id}&from=0`)).json;
    return o.state === 'done' ? o : null;
  });
};
let failed = 0;

// ps helpers: who is alive, and what hangs under a pid (the shell under the relay, a running `sleep` under the shell)
const psTable = () => execFileSync('ps', ['-axo', 'pid=,ppid=,command=']).toString().split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] })).filter((p) => !/<defunct>$|^\(.*\)$/.test(p.cmd)); // (a zombie waiting for a parent that does not reap, e.g. PID 1 in a container without an init, holds nothing: it is not a leftover)
const alive = (pid) => psTable().some((p) => p.pid === pid);
const tree = (root) => { const t = psTable(); const out = []; const walk = (pid) => { for (const p of t) if (p.ppid === pid) { out.push(p); walk(p.pid); } }; walk(root); return out; };
const relayPids = new Set();
const sess = async () => { const j = (await call('GET', '/sessions')).json; for (const s of j.sessions) if (s.diag.pid) relayPids.add(s.diag.pid); return j; };
const inSession = (sid) => async (cmd) => {
  const r = await call('POST', '/run', { cmd, sessionId: sid });
  assert.equal(r.status, 200, `run ${JSON.stringify(cmd)} in ${sid} -> ${JSON.stringify(r.json)}`);
  return until(`block ${r.json.id} in ${sid}`, async () => { const o = (await call('GET', `/out?id=${r.json.id}&from=0&sessionId=${sid}`)).json; return o.state === 'done' ? o : null; });
};
const openTab = async (cwd) => {
  const r = await call('POST', '/sessions', { cwd });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const sid = r.json.sessionId;
  await until(`${sid} ready`, async () => (await call('GET', `/state?outs=0&sessionId=${sid}`)).json.state === 'ready');
  return sid;
};
const only = process.env.SMOKE_ONLY ? new RegExp(process.env.SMOKE_ONLY, 'i') : null; // (to run a few steps by name: SMOKE_ONLY='GET /git')
const step = async (name, fn) => { if (only && !only.test(name)) return; try { await fn(); console.log(`  ok   ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.message}`); } };

try {
  await until('service', async () => (await call('GET', '/health').catch(() => null))?.status === 200, 5000);
  console.log(`shell: ${shell}`);
  assert.equal((await call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell })).status, 200);
  await until('shell ready', async () => (await call('GET', '/state?outs=0')).json.state === 'ready');

  await step('state carries a stable boot id (the panel keys its saved fold state on it)', async () => {
    const x = (await call('GET', '/state?outs=0')).json.boot;
    assert.ok(Number.isInteger(x) && x > 0);
    assert.equal((await call('GET', '/state?outs=0')).json.boot, x);
  });
  await step('echo -> one block, exit 0, clean output', async () => {
    const b = await ran('echo hello');
    assert.equal(b.exit, 0); assert.equal(b.data.trim(), 'hello');
  });
  await step('failing command keeps its exit code and stderr', async () => {
    const b = await ran('ls /nonexistent-dir');
    assert.notEqual(b.exit, 0); assert.match(b.data, /No such file/);
  });
  await step('exit code is the real one', async () => { assert.equal((await ran('sh -c "exit 7"')).exit, 7); });
  await step('comment-only line closes without output', async () => {
    const b = await ran('# nothing to see');
    assert.equal(b.data.trim(), '');
  });
  await step('multi-line command is a single block', async () => {
    const b = await ran('for i in 1 2 3; do\n  echo n$i\ndone');
    assert.equal(b.exit, 0); assert.match(b.data, /n1[\s\S]*n2[\s\S]*n3/);
  });
  await step('cd persists and the cwd follows', async () => {
    await ran('cd /usr');
    assert.equal((await call('GET', '/state?outs=0')).json.cwd.replace(/^\/private/, ''), '/usr');
    assert.match((await ran('pwd')).data, /\/usr/);
  });
  // A program that prints an OSC and never ends it used to swallow the marker that closes the block (it stayed "running" for good).
  await step('an OSC with no terminator (printf, a cut-off title, a truncated file) does not leave the block running', async () => {
    const o = await ran("printf 'pre-\\033]133;Z;abc-after\\n'");
    assert.equal(o.exit, 0);
    assert.ok(o.data.startsWith('pre-'), JSON.stringify(o.data));
    assert.ok(!o.data.includes('\x1b]'), 'no OSC introducer in the output');
    const t = await ran("printf '\\033]0;titulo\\n'");
    assert.equal(t.exit, 0);
    const f = join(mkdtempSync(join(tmpdir(), 'termblocks-smoke-osc-')), 'cut.txt');
    writeFileSync(f, 'line one\nstart \x1b]8;;http://example.com/never-closed\nline three\n');
    const c = await ran(`cat '${f}'`);
    assert.equal(c.exit, 0);
    assert.match(c.data, /line one/);
    assert.match(c.data, /line three/);
    assert.equal((await ran('echo still-fine')).data.trim(), 'still-fine', 'and the next command runs');
    assert.equal((await call('GET', '/state?outs=0')).json.busy, false);
  });
  await step('colors come through as SGR', async () => {
    assert.match((await ran('printf "\\033[31mred\\033[0m\\n"')).data, /\x1b\[31mred/);
  });
  await step('resize reaches the pty', async () => {
    await call('POST', '/resize', { cols: 77, rows: 20 });
    await sleep(200);
    assert.match((await ran('stty size')).data, /20 77/);
  });
  await step('pager is off (git/less would hang a block)', async () => {
    assert.match((await ran('echo $PAGER')).data, /cat/);
  });
  await step('big output is capped and still finishes', async () => {
    const b = await ran('yes line | head -n 400000');
    assert.equal(b.exit, 0); assert.ok(b.truncated); assert.ok(b.len <= 1_000_000);
  });
  await step('long command can be interrupted (Ctrl-C)', async () => {
    const r = await call('POST', '/run', { cmd: 'sleep 30' });
    await sleep(500);
    await call('POST', '/input', { data: '\x03' });
    const b = await until('interrupt', async () => { const o = (await call('GET', `/out?id=${r.json.id}&from=0`)).json; return o.state === 'done' ? o : null; }, 5000);
    assert.notEqual(b.exit, 0);
  });
  await step('stdin reaches a running program', async () => {
    const r = await call('POST', '/run', { cmd: 'read x; echo got:$x' });
    await sleep(400);
    await call('POST', '/input', { data: 'banana\n' });
    const b = await until('read', async () => { const o = (await call('GET', `/out?id=${r.json.id}&from=0`)).json; return o.state === 'done' ? o : null; }, 5000);
    assert.match(b.data, /got:banana/);
  });
  await step('second run while busy is refused', async () => {
    const r = await call('POST', '/run', { cmd: 'sleep 2' });
    assert.equal((await call('POST', '/run', { cmd: 'echo x' })).status, 409);
    await call('POST', '/input', { data: '\x03' });
    await until('free', async () => !(await call('GET', '/state?outs=0')).json.busy, 5000);
    assert.ok(r.json.id);
  });
  await step('/submit: idle shell runs, busy shell gets stdin, back-to-back submits never lose a command', async () => {
    const a = await call('POST', '/submit', { cmd: 'echo first' });
    assert.equal(a.json.mode, 'run');
    await until('first done', async () => (await call('GET', `/out?id=${a.json.block.id}&from=0`)).json.state === 'done');
    const b = await call('POST', '/submit', { cmd: 'read v; echo v=$v' });
    assert.equal(b.json.mode, 'run');
    await sleep(300);
    assert.equal((await call('POST', '/submit', { cmd: 'typed' })).json.mode, 'input');
    const done = await until('read done', async () => { const o = (await call('GET', `/out?id=${b.json.block.id}&from=0`)).json; return o.state === 'done' ? o : null; }, 5000);
    assert.match(done.data, /v=typed/);
  });
  await step('full-screen program is flagged, not dumped', async () => {
    const b = await ran('printf "\\033[?1049hGARBAGE\\033[?1049l"; echo after');
    assert.ok(b.fullscreen); assert.ok(!b.data.includes('GARBAGE')); assert.match(b.data, /after/);
  });

  // ---- several sessions (tabs) -------------------------------------------------------------------------------
  let A; let B; let C;
  await step('3 sessions: independent shells, each with its own id; no sessionId means the initial one', async () => {
    A = (await sess()).initial;
    B = await openTab(tmpdir());
    C = await openTab(tmpdir());
    const j = await sess();
    assert.deepEqual(j.sessions.map((x) => x.sessionId), [A, B, C]);
    assert.equal(new Set(j.sessions.map((x) => x.diag.pid)).size, 3, 'three different relays');
    assert.equal((await call('GET', '/state?outs=0')).json.sessionId, A);
  });
  await step('cd in one session does not move the others', async () => {
    const a0 = (await call('GET', `/state?outs=0&sessionId=${A}`)).json.cwd;
    await inSession(B)('cd /etc'); await inSession(C)('cd /var');
    const pwd = async (sid) => (await inSession(sid)('pwd')).data.trim().replace(/^\/private/, '');
    assert.equal(await pwd(B), '/etc'); assert.equal(await pwd(C), '/var');
    assert.equal((await call('GET', `/state?outs=0&sessionId=${A}`)).json.cwd, a0, 'A did not move');
    assert.equal(await pwd(A), a0.replace(/^\/private/, ''));
  });
  await step('export in one session is not seen by the others', async () => {
    await inSession(B)('export FOO=bee'); await inSession(C)('export FOO=sea');
    assert.equal((await inSession(B)('echo "[$FOO]"')).data.trim(), '[bee]');
    assert.equal((await inSession(C)('echo "[$FOO]"')).data.trim(), '[sea]');
    assert.equal((await inSession(A)('echo "[$FOO]"')).data.trim(), '[]');
  });
  await step('Ctrl-C reaches only the session it is sent to', async () => {
    const ra = await call('POST', '/run', { cmd: 'sleep 31', sessionId: A });
    const rb = await call('POST', '/run', { cmd: 'sleep 32', sessionId: B });
    await sleep(500);
    await call('POST', '/input', { data: '\x03', sessionId: B });
    await until('B interrupted', async () => (await call('GET', `/out?id=${rb.json.id}&from=0&sessionId=${B}`)).json.state === 'done', 5000);
    await sleep(500);
    assert.equal((await call('GET', `/out?id=${ra.json.id}&from=0&sessionId=${A}`)).json.state, 'running', 'A is still running');
    await call('POST', '/input', { data: '\x03', sessionId: A });
    await until('A interrupted', async () => (await call('GET', `/out?id=${ra.json.id}&from=0&sessionId=${A}`)).json.state === 'done', 5000);
  });
  await step('closing a tab kills only that shell: no orphan (ps), the others keep working', async () => {
    const rb = await call('POST', '/run', { cmd: 'sleep 4242', sessionId: B });
    await sleep(600);
    const pidB = (await call('GET', `/state?outs=0&sessionId=${B}`)).json.diag.pid;
    const kids = tree(pidB);
    assert.ok(kids.some((p) => /sleep 4242/.test(p.cmd)), `the running sleep hangs under the relay: ${JSON.stringify(kids.map((p) => p.cmd))}`);
    assert.ok(kids.some((p) => /zsh|bash/.test(p.cmd)), 'and so does the shell');
    const refused = await call('POST', '/close', { sessionId: B });
    assert.equal(refused.status, 409); assert.equal(refused.json.busy, true, 'closing a busy tab needs force');
    const pidA = (await call('GET', `/state?outs=0&sessionId=${A}`)).json.diag.pid;
    const pidC = (await call('GET', `/state?outs=0&sessionId=${C}`)).json.diag.pid;
    const keepA = tree(pidA).length; const keepC = tree(pidC).length;
    const closed = await call('POST', '/close', { sessionId: B, force: true });
    assert.equal(closed.status, 200); assert.deepEqual(closed.json.sessions.map((x) => x.sessionId), [A, C]);
    await until('relay and its tree gone', async () => !alive(pidB) && kids.every((p) => !alive(p.pid)), 5000);
    assert.ok(alive(pidA) && alive(pidC), 'the other relays are alive');
    assert.equal(tree(pidA).length, keepA); assert.equal(tree(pidC).length, keepC);
    assert.equal((await call('GET', `/state?outs=0&sessionId=${B}`)).status, 404);
    assert.equal((await inSession(C)('echo "[$FOO]"')).data.trim(), '[sea]', 'C is untouched');
    void rb;
  });
  await step('background job dies with its tab too', async () => {
    const T = await openTab(tmpdir());
    await inSession(T)('sleep 4343 &');
    const pidT = (await call('GET', `/state?outs=0&sessionId=${T}`)).json.diag.pid;
    const kids = tree(pidT);
    assert.ok(kids.some((p) => /sleep 4343/.test(p.cmd)), 'the background sleep exists');
    assert.equal((await call('POST', '/close', { sessionId: T })).status, 200, 'an idle tab closes without force');
    await until('tree gone', async () => !alive(pidT) && kids.every((p) => !alive(p.pid)), 5000);
  });
  await step('limit of 8 sessions: a clear 409; memory share shrinks and grows back', async () => {
    assert.equal((await sess()).caps.blocks, 100, '2 sessions: half of 200 blocks each');
    const opened = [];
    while ((await sess()).sessions.length < 8) opened.push(await openTab(tmpdir()));
    const j = await sess();
    assert.equal(j.caps.blocks, 25); assert.equal(j.caps.chars, 750000);
    const over = await call('POST', '/sessions', { cwd: tmpdir() });
    assert.equal(over.status, 409); assert.match(over.json.error, /Limit of 8 sessions/);
    assert.equal((await sess()).sessions.length, 8, 'nothing was opened');
    for (const sid of opened) assert.equal((await call('POST', '/close', { sessionId: sid, force: true })).status, 200);
    assert.equal((await sess()).caps.blocks, 100);
  });
  await step('unknown session id is a 404, not a fallback to another shell', async () => {
    assert.equal((await call('POST', '/run', { cmd: 'echo x', sessionId: 's999' })).status, 404);
    assert.equal((await call('POST', '/input', { data: 'x', sessionId: 's999' })).status, 404);
  });
  await step('closing the last tab opens a fresh one (the panel is never without a shell)', async () => {
    const first = (await sess()).sessions.map((x) => x.sessionId);
    let last;
    for (const sid of first) last = await call('POST', '/close', { sessionId: sid, force: true });
    assert.equal(last.status, 200); assert.ok(last.json.created, 'a replacement was created');
    const j = await sess();
    assert.equal(j.sessions.length, 1); assert.ok(!first.includes(j.sessions[0].sessionId), 'it is a new session');
    assert.equal(j.initial, j.sessions[0].sessionId);
    await until('replacement ready', async () => (await call('GET', '/state?outs=0')).json.state === 'ready');
    assert.match((await call('POST', '/run', { cmd: 'echo alive' })).status === 200 ? 'ok' : 'no', /ok/);
  });

  // ---- stopping the service with commands running in extra tabs (the orphan bug) ------------------------------
  // dir: the data directory (default: a fresh temp one; null = none at all). Always a directory of our own, never OpenChamber's.
  const spawnSvc = async ({ dir, env = {}, home } = {}) => {
    const p = await free();
    const dataDir = dir === undefined ? mkdtempSync(join(tmpdir(), 'termblocks-smoke2-')) : dir;
    const proc = spawn(process.execPath, [join(root, 'service/main.js')], {
      env: { PATH: process.env.PATH, HOME: home ?? process.env.HOME, OPENCHAMBER_SERVICE_PORT: String(p), OPENCHAMBER_SERVICE_TOKEN: 'smoke2', ...(dataDir ? { OPENCHAMBER_SERVICE_DATA_DIR: dataDir } : {}), ...env },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    const c = async (method, path, body) => {
      const r = await fetch(`http://127.0.0.1:${p}${path}`, { method, headers: { authorization: 'Bearer smoke2', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, json: await r.json() };
    };
    await until('second service', async () => (await c('GET', '/health').catch(() => null))?.status === 200, 5000);
    return { proc, call: c, dir: dataDir, port: p };
  };
  const familyOf = (roots) => { // the relays and everything below them, as they are now
    const t = psTable(); const out = new Map();
    const walk = (pid) => { for (const p of t) if (p.ppid === pid && !out.has(p.pid)) { out.set(p.pid, p.cmd); walk(p.pid); } };
    for (const r of roots) { const me = t.find((p) => p.pid === r); if (me) out.set(r, me.cmd); walk(r); }
    return out;
  };
  const stopWithJobs = async (signal) => {
    const { proc, call: c } = await spawnSvc();
    try {
      await c('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24 });
      const ids = [(await c('GET', '/sessions')).json.initial];
      for (let i = 0; i < 2; i++) ids.push((await c('POST', '/sessions', { cwd: tmpdir() })).json.sessionId);
      await until('3 shells ready', async () => (await c('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 15000);
      assert.equal((await c('POST', '/run', { cmd: 'sleep 4545', sessionId: ids[1] })).status, 200);
      assert.equal((await c('POST', '/run', { cmd: 'yes 4546 > /dev/null', sessionId: ids[2] })).status, 200);
      await sleep(800);
      const relays = (await c('GET', '/sessions')).json.sessions.map((x) => x.diag.pid);
      const fam = familyOf(relays);
      assert.equal(relays.length, 3);
      assert.ok([...fam.values()].some((x) => /sleep 4545/.test(x)) && [...fam.values()].some((x) => /yes 4546/.test(x)), 'both jobs are running');
      assert.ok(fam.size >= 8, `3 relays + 3 shells + 2 jobs, saw ${fam.size}`);
      proc.kill(signal);
      let left = [];
      try {
        await until(`everything gone after ${signal}`, async () => { const t = psTable(); left = [...fam.keys()].filter((pid) => t.some((p) => p.pid === pid)); return left.length === 0; }, 9000);
      } catch (e) {
        for (const pid of left) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } // do not leave the mess behind
        throw new Error(`left behind after ${signal}: ${left.map((pid) => `${pid} ${fam.get(pid).slice(-30)}`).join(', ')}`);
      }
    } finally { try { proc.kill('SIGKILL'); } catch { /* gone */ } }
  };
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGKILL']) {
    await step(`${sig} to the service with sleep/yes running in extra tabs: no relay, shell or job left (ps)`, () => stopWithJobs(sig));
  }
  await step('initial session follows the project directory only while nothing ran in it; new tabs are never moved', async () => {
    const { proc, call: c } = await spawnSvc();
    try {
      await c('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24 });
      const A2 = (await c('GET', '/sessions')).json.initial;
      await until('ready', async () => (await c('GET', '/state?outs=0')).json.state === 'ready', 15000);
      const moved = await c('POST', '/follow', { cwd: '/usr' });
      assert.equal(moved.json.followed, true); assert.equal(moved.json.session.cwd, '/usr');
      await until('ready again', async () => (await c('GET', '/state?outs=0')).json.state === 'ready', 15000);
      assert.equal((await c('POST', '/follow', { cwd: '/usr' })).json.followed, false, 'same directory: nothing to do');
      const other = (await c('POST', '/sessions', { cwd: tmpdir() })).json.sessionId;
      assert.match((await c('POST', '/follow', { cwd: '/etc', sessionId: other })).json.reason, /not the initial/);
      assert.equal((await c('POST', '/follow', { cwd: '/no/such/dir' })).json.followed, false);
      assert.equal((await c('POST', '/run', { cmd: 'echo hi', sessionId: A2 })).status, 200);
      await until('ran', async () => (await c('GET', `/state?outs=0&sessionId=${A2}`)).json.blocks.every((b) => b.state === 'done') && (await c('GET', `/state?outs=0&sessionId=${A2}`)).json.blocks.length === 1);
      const late = await c('POST', '/follow', { cwd: '/etc' });
      assert.equal(late.json.followed, false); assert.match(late.json.reason, /already ran/);
      assert.equal((await c('GET', `/state?outs=0&sessionId=${A2}`)).json.cwd.replace(/^\/private/, ''), '/usr', 'not moved under the user');
    } finally { proc.kill('SIGTERM'); }
  });

  // ---- persistence: tabs and blocks survive a restart of the service ------------------------------------
  const exited = (proc) => new Promise((r) => (proc.exitCode !== null || proc.signalCode !== null ? r() : proc.once('exit', r)));
  const stopClean = async (proc) => { const e = exited(proc); proc.kill('SIGTERM'); await Promise.race([e, sleep(9000).then(() => { throw new Error('the service did not stop'); })]); };
  const stateDir = (dir) => join(dir, 'termblocks-state');
  const norm = (p) => p.replace(/^\/private/, '');
  const runIn = (c) => async (sid, cmd) => {
    const r = await c('POST', '/run', { cmd, sessionId: sid });
    assert.equal(r.status, 200, `run ${JSON.stringify(cmd)} in ${sid} -> ${JSON.stringify(r.json)}`);
    return until(`block ${r.json.id}`, async () => { const o = (await c('GET', `/out?id=${r.json.id}&from=0&sessionId=${sid}`)).json; return o.state === 'done' ? o : null; });
  };
  const allReady = async (c, ms = 20000) => {
    try { return await until('shells ready', async () => (await c('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), ms); } catch (e) {
      // say what the shells were doing (their startup output; never anything from the owner's saved data)
      const j = (await c('GET', '/sessions').catch(() => ({ json: { sessions: [] } }))).json;
      throw new Error(`${e.message} after ${ms} ms: ${JSON.stringify(j.sessions.map((x) => ({ id: x.sessionId, state: x.state, err: x.error, pid: x.diag.pid, startup: String(x.diag.startup).slice(-200) })))}`);
    }
  };

  await step('restart: tabs, history, folders and ids come back; a running command is "interrupted"; files are 0600 in a 0700 dir', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-persist-'));
    const gone = mkdtempSync(join(tmpdir(), 'termblocks-smoke-gone-'));
    const a = await spawnSvc({ dir });
    let b = null;
    try {
      const attach = (c, cwd) => c('POST', '/attach', { cwd, cols: 90, rows: 24 });
      await attach(a.call, tmpdir());
      const sa = (await a.call('GET', '/sessions')).json.initial;
      const sb = (await a.call('POST', '/sessions', { cwd: tmpdir() })).json.sessionId;
      await allReady(a.call);
      const ra = runIn(a.call);
      await ra(sa, 'echo hist-A-secret-looking-line');
      await ra(sa, 'cd /usr');
      await ra(sb, `cd ${gone}`);
      await ra(sb, 'echo hist-B');
      assert.equal((await a.call('POST', '/run', { cmd: 'sleep 4747', sessionId: sb })).status, 200);
      await sleep(700);
      const before = (await a.call('GET', '/sessions')).json;
      const maxIdA = Math.max(...before.sessions.find((x) => x.sessionId === sa).blocks.map((x) => x.id));
      await stopClean(a.proc);
      rmSync(gone, { recursive: true }); // B's folder disappears while the service is down

      const d = stateDir(dir);
      assert.equal(statSync(d).mode & 0o777, 0o700, 'the state directory is 0700');
      const names = readdirSync(d).sort();
      assert.deepEqual(names, [META_FILE, `session-${sa}.json`, `session-${sb}.json`].sort(), 'only our files, no temp left after a clean stop');
      for (const n of names) assert.equal(statSync(join(d, n)).mode & 0o777, 0o600, `${n} is 0600`);

      b = await spawnSvc({ dir });
      const j = (await b.call('GET', '/sessions')).json;
      assert.equal(j.store, before.store, 'the saved state keeps its identity'); assert.notEqual(j.boot, before.boot, 'but this is another run');
      assert.deepEqual(j.sessions.map((x) => x.sessionId), [sa, sb]); assert.equal(j.initial, sa);
      assert.deepEqual([j.restore.persistence, j.restore.restored, j.restore.ignored, j.restore.bad, j.restore.interrupted], [true, 2, 0, 0, 1]);
      assert.ok(j.sessions.every((x) => x.state === 'none' && x.diag.pid === null), 'no shell yet: they start at the first attach');
      const A = (await b.call('GET', `/state?sessionId=${sa}`)).json;
      assert.ok(A.blocks.some((x) => x.cmd === 'echo hist-A-secret-looking-line' && x.out.trim() === 'hist-A-secret-looking-line' && x.exit === 0), 'history is back, with its output');
      const B = (await b.call('GET', `/state?sessionId=${sb}`)).json;
      const sleeping = B.blocks.find((x) => x.cmd === 'sleep 4747');
      assert.deepEqual([sleeping.state, sleeping.exit, sleeping.interrupted], ['done', 130, true]);
      assert.ok(B.blocks.filter((x) => x.cmd !== 'sleep 4747').every((x) => x.interrupted === false), 'only the one that was running');
      await until('the interrupted command is not running', async () => !psTable().some((p) => /^sleep 4747$/.test(p.cmd)), 3000); // anchored: other processes may merely mention it

      await attach(b.call, '/etc'); await allReady(b.call);
      const rb = runIn(b.call);
      assert.equal(norm((await rb(sa, 'pwd')).data.trim()), '/usr', 'A starts in its last folder');
      assert.equal(norm((await rb(sb, 'pwd')).data.trim()), '/etc', 'B\'s folder is gone: it starts in the project folder');
      const next = (await rb(sa, 'echo again'));
      assert.ok(next.id > maxIdA + 500, `block ids continue past the saved ones (${next.id} after ${maxIdA})`);
      // closing a tab removes its file; the other stays
      assert.equal((await b.call('POST', '/close', { sessionId: sb, force: true })).status, 200);
      await until('file removed', async () => !existsSync(join(d, `session-${sb}.json`)), 5000);
      assert.ok(existsSync(join(d, `session-${sa}.json`)));
      const c3 = (await b.call('POST', '/sessions', { cwd: tmpdir() })).json.sessionId;
      assert.notEqual(c3, sb, 'a closed tab\'s id is never handed out again'); assert.equal(Number(c3.slice(1)), 3);
    } finally { for (const x of [a, b]) if (x) { try { x.proc.kill('SIGKILL'); } catch { /* gone */ } } }
  });

  await step('restart: a tab nobody used still follows the project folder; a folder that exists is kept for tabs that ran commands', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-persist-'));
    const a = await spawnSvc({ dir });
    let b = null;
    try {
      await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24 });
      await allReady(a.call);
      await stopClean(a.proc);
      b = await spawnSvc({ dir });
      const j = (await b.call('GET', '/sessions')).json;
      assert.equal(j.restore.restored, 1);
      await b.call('POST', '/attach', { cwd: '/usr', cols: 90, rows: 24 }); await allReady(b.call);
      assert.equal(norm((await runIn(b.call)(j.initial, 'pwd')).data.trim()), '/usr', 'the unused initial tab starts in the project folder');
    } finally { for (const x of [a, b]) if (x) { try { x.proc.kill('SIGKILL'); } catch { /* gone */ } } }
  });

  await step('no data directory: nothing is written anywhere, state stays in memory, the service works', async () => {
    const home = mkdtempSync(join(tmpdir(), 'termblocks-smoke-home-'));
    const a = await spawnSvc({ dir: null, home });
    try {
      await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24 }); await allReady(a.call);
      const j = (await a.call('GET', '/sessions')).json;
      assert.equal(j.restore.persistence, false); assert.equal(j.sessions[0].diag.persist.enabled, false);
      assert.match((await runIn(a.call)(j.initial, 'echo mem')).data, /mem/);
      await sleep(1500);
      // (macOS' Python.app creates ~/Library by itself; what must not appear is anything of ours)
      assert.deepEqual(readdirSync(home).filter((n) => n !== 'Library'), [], 'no file in the home directory either');
      assert.ok(!existsSync(join(home, '.termblocks')));
    } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
  });

  await step('kill -9 in the middle of heavy writes (5 rounds): every file still loads, nothing is corrupt, no temp file survives a start', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-kill9-'));
    const d = stateDir(dir);
    const flood = `for i in $(seq 1 6000); do head -c 20000 /dev/zero | tr '\\0' x; echo " line $i"; done`; // (long enough that it is still running when the kill lands, also on a fast Linux box)
    let interrupted = 0; let store0 = null; let svc = null;
    try {
      for (let round = 0; round < 5; round++) {
        svc = await spawnSvc({ dir, env: { TERMBLOCKS_PERSIST_DEBOUNCE_MS: '10' } }); // writes back to back, so the kill lands inside one
        const first = (await svc.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24 })).json;
        // (a temp file of THIS process is just a write in progress; the ones left by the killed one must be gone)
        const stale = readdirSync(d).filter((n) => n.startsWith('.') && n.endsWith('.tmp') && !n.includes(`.${svc.proc.pid}.`));
        assert.deepEqual(stale, [], `round ${round}: stale temp files were removed at start`);
        assert.equal(first.restore.bad, 0, `round ${round}: nothing was unreadable`);
        interrupted += first.restore.interrupted;
        store0 ??= first.store; assert.equal(first.store, store0, 'the identity of the saved state never changed');
        while ((await svc.call('GET', '/sessions')).json.sessions.length < 3) await svc.call('POST', '/sessions', { cwd: tmpdir() });
        await allReady(svc.call, 90000); // generous: this step keeps the service writing as fast as it can, and the machine may be busy
        const ids = (await svc.call('GET', '/sessions')).json.sessions.map((x) => x.sessionId);
        for (const id of ids) assert.equal((await svc.call('POST', '/run', { cmd: flood, sessionId: id })).status, 200);
        await sleep(250 + Math.floor(Math.random() * 800));
        const relays = (await svc.call('GET', '/sessions')).json.sessions.map((x) => x.diag.pid);
        const fam = familyOf(relays);
        const dead = exited(svc.proc);
        svc.proc.kill('SIGKILL');
        await dead;
        await until(`round ${round}: relays and shells gone`, async () => { const t = psTable(); return [...fam.keys()].every((pid) => !t.some((p) => p.pid === pid)); }, 12000);
        const names = readdirSync(d);
        assert.ok(!names.some((n) => n.endsWith('.bad')), `round ${round}: no file was set aside`);
        let checked = 0;
        for (const n of names) {
          if (!isStoreFile(n)) continue;
          const text = readFileSync(join(d, n), 'utf8');
          assert.ok((n === META_FILE ? parseMeta(text) : parseSession(text)) !== null, `round ${round}: ${n} (${text.length} bytes) is intact`);
          checked++;
        }
        assert.ok(checked >= 4, `round ${round}: meta and 3 tabs on disk (${checked})`);
      }
      svc = await spawnSvc({ dir });
      const j = (await svc.call('GET', '/sessions')).json;
      assert.deepEqual([j.restore.bad, j.sessions.length], [0, 3]);
      assert.ok(interrupted + j.restore.interrupted >= 1, 'blocks that were running when the service was killed came back as interrupted');
      assert.ok(!readdirSync(d).some((n) => n.endsWith('.tmp') && !n.includes(`.${svc.proc.pid}.`)), 'no temp file of a dead process after the last start');
    } finally { if (svc) { try { svc.proc.kill('SIGKILL'); } catch { /* gone */ } } }
  });

  // ---- Ctrl-R: the shell's own history file, read only. Always a temp file, never the owner's. ---------------
  await step('/histfile: reads the end of a temp $HISTFILE (newest first, deduped), changes nothing, copies nothing into the saved state', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-hist-'));
    const hf = join(dir, 'histfile');
    const secret = 'echo HISTFILE-SECRET-MARKER-4f9c';
    const lines = shell === 'zsh'
      ? [': 1700000001:0;ls -la', `: 1700000002:0;${secret}`, ': 1700000003:0;for i in 1 2; do\\', '  echo $i\\', 'done', ': 1700000004:0;ls -la', ': 1700000005:0;git status']
      : ['#1700000001', 'ls -la', '#1700000002', secret, 'for i in 1 2; do echo $i; done', 'ls -la', 'git status'];
    writeFileSync(hf, `${lines.join('\n')}\n`);
    const before = statSync(hf);
    const dataDir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-histdata-'));
    // (an interactive bash rewrites and trims its HISTFILE by itself when it exits, 500 lines by default: that is the shell's own
    // doing, so these services' shells are told not to trim, and "untouched" is checked right after OUR read, before any shell exits)
    const noTrim = { HISTFILESIZE: '-1', HISTSIZE: '100000' };
    const a = await spawnSvc({ dir: dataDir, env: { HISTFILE: hf, ...noTrim } });
    try {
      await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell }); await allReady(a.call);
      const r = await a.call('GET', '/histfile');
      assert.equal(r.status, 200); assert.equal(r.json.available, true, `histfile: ${JSON.stringify({ ...r.json, entries: r.json.entries?.length })}`); assert.equal(r.json.shell, shell);
      const e = r.json.entries;
      assert.deepEqual(e.slice(0, 2), ['git status', 'ls -la'], 'newest first, the older "ls -la" is a duplicate');
      assert.ok(e.includes(secret) && e.includes(shell === 'zsh' ? 'for i in 1 2; do\n  echo $i\ndone' : 'for i in 1 2; do echo $i; done'));
      assert.equal(e.length, new Set(e).size);
      assert.equal(JSON.stringify(r.json).includes('"error"'), false);
      const mid = statSync(hf);
      assert.deepEqual([mid.size, mid.mtimeMs], [before.size, before.mtimeMs], 'reading did not touch the history file');
      assert.equal(readFileSync(hf, 'utf8'), `${lines.join('\n')}\n`);
      // a big file: only the end is read, and it says so
      const big = join(dir, 'big');
      writeFileSync(big, Array.from({ length: 200_000 }, (_, i) => `command number ${i} with some padding to make it longer`).join('\n'));
      const bigSize = statSync(big).size;
      const b = await spawnSvc({ dir: mkdtempSync(join(tmpdir(), 'termblocks-smoke-histdata-')), env: { HISTFILE: big, ...noTrim } });
      try {
        await b.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell }); await allReady(b.call);
        const rb = (await b.call('GET', '/histfile')).json;
        assert.equal(rb.available, true, `big: ${JSON.stringify({ ...rb, entries: rb.entries?.length })}`); assert.equal(rb.truncated, true, 'big file: truncated');
        assert.equal(rb.entries[0], 'command number 199999 with some padding to make it longer', 'the END of the file');
        assert.ok(rb.entries.length <= 5000);
        assert.equal(statSync(big).size, bigSize, 'the big history file was not touched by the read');
      } finally { await stopClean(b.proc).catch(() => b.proc.kill('SIGKILL')); }
      // a run, so state is written; then the marker must not be anywhere in the saved state
      await runIn(a.call)((await a.call('GET', '/sessions')).json.initial, 'echo hello');
      await stopClean(a.proc);
      const d = stateDir(dataDir);
      for (const n of readdirSync(d)) assert.ok(!readFileSync(join(d, n), 'utf8').includes('HISTFILE-SECRET-MARKER'), `${n} does not hold history file content`);
    } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
  });
  await step('/histfile: a missing file, a directory or no permission is an inert answer with a reason, never an error; no token = 401', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-hist-'));
    const asDir = join(dir, 'adir'); mkdirSync(asDir);
    const secretFile = join(dir, 'locked'); writeFileSync(secretFile, 'ls\n', { mode: 0o000 });
    const results = [];
    for (const [hf, reason] of [[join(dir, 'nope'), 'not found'], [asDir, 'not a regular file'], ...(process.getuid?.() === 0 ? [] : [[secretFile, 'not readable']])]) {
      const a = await spawnSvc({ env: { HISTFILE: hf } });
      try {
        await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell }); await allReady(a.call);
        const r = await a.call('GET', '/histfile');
        assert.equal(r.status, 200, `${reason}: status`);
        assert.deepEqual([r.json.available, r.json.reason, r.json.entries.length], [false, reason, 0]);
        results.push(reason);
        if (results.length === 1) {
          const bare = await fetch(`http://127.0.0.1:${a.port}/histfile`);
          assert.equal(bare.status, 401, 'no token: refused'); assert.ok(!(await bare.text()).includes('entries'));
        }
      } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
    }
    assert.ok(results.length >= 2);
  });

  // A FIFO where the history file should be must not freeze the service (opening one for reading waits for a writer; this once
  // blocked the whole service, /health included). Real mkfifo files, and a holder process that keeps a writer attached.
  await step('/histfile on a FIFO ($HISTFILE, with and without a writer attached, and the default ~/ location): inert answer, service never blocks', async () => {
    const mk = (p) => execFileSync('mkfifo', [p]);
    const holders = [];
    const quickly = async (a, path, what) => {
      const t0 = Date.now();
      const r = await fetch(`http://127.0.0.1:${a.port}${path}`, { headers: { authorization: 'Bearer smoke2' }, signal: AbortSignal.timeout(3000) }).catch((e) => { throw new Error(`${what}: no answer in 3 s (${e.name}) - the service is blocked`); });
      assert.ok(Date.now() - t0 < 2500, `${what}: slow`);
      return r.json();
    };
    try {
      const cases = [
        ['HISTFILE is a FIFO, no writer', async () => { const d = mkdtempSync(join(tmpdir(), 'termblocks-smoke-fifo-')); const f = join(d, 'h'); mk(f); return { env: { HISTFILE: f } }; }],
        ['HISTFILE is a FIFO, a writer attached', async () => { const d = mkdtempSync(join(tmpdir(), 'termblocks-smoke-fifo-')); const f = join(d, 'h'); mk(f); holders.push(spawn('sh', ['-c', 'exec 3<>"$1"; exec sleep 60', 'sh', f], { stdio: 'ignore' })); await sleep(300); return { env: { HISTFILE: f } }; }],
        ['the default history file in $HOME is a FIFO', async () => { const h = mkdtempSync(join(tmpdir(), 'termblocks-smoke-fifohome-')); mk(join(h, shell === 'zsh' ? '.zsh_history' : '.bash_history')); return { home: h, env: {} }; }],
      ];
      for (const [what, make] of cases) {
        const opts = await make();
        const a = await spawnSvc(opts);
        try {
          // (the tab's own shell may wait on that FIFO itself: that is the shell's business, not the service's, so no waiting for "ready")
          assert.equal((await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell })).status, 200);
          for (let i = 0; i < 3; i++) {
            const r = await quickly(a, '/histfile', what);
            assert.deepEqual([r.available, r.reason, r.entries.length], [false, 'not a regular file', 0], what);
            assert.equal((await quickly(a, '/health', `${what}: /health afterwards`)).ok, true);
          }
        } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
      }
    } finally { for (const h of holders) { try { h.kill('SIGKILL'); } catch { /* gone */ } } }
  });
  await step('a saved-state file that is a FIFO does not block the start: set aside, the service answers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-fifostate-'));
    const d = join(dir, 'termblocks-state'); mkdirSync(d, { mode: 0o700 });
    execFileSync('mkfifo', [join(d, 'session-s1.json')]);
    execFileSync('mkfifo', [join(d, 'meta.json')]);
    const hold = spawn('sh', ['-c', 'exec 3<>"$1"; exec sleep 60', 'sh', join(d, 'session-s1.json')], { stdio: 'ignore' });
    await sleep(300);
    const a = await spawnSvc({ dir }); // spawnSvc itself waits for /health: a blocked start would fail right there
    try {
      const j = (await a.call('GET', '/sessions')).json;
      assert.deepEqual([j.restore.restored, j.restore.bad], [0, 2], 'both were refused as unreadable, nothing was restored');
      assert.ok(existsSync(join(d, 'session-s1.json.bad')) && existsSync(join(d, 'meta.json.bad')), 'set aside, so they are not tried again');
    } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } hold.kill('SIGKILL'); }
  });

  // config.json as a FIFO: writing it with a plain write would open it and wait for a reader forever. The service writes it
  // atomically (temp file + rename), which replaces the FIFO without opening it.
  await step('config.json is a FIFO (with and without a writer attached): POST /restart answers, /health stays alive, config.json becomes a regular file', async () => {
    const holders = [];
    try {
      for (const held of [false, true]) {
        const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-cfgfifo-'));
        const cfg = join(dir, 'config.json');
        execFileSync('mkfifo', [cfg]);
        if (held) { holders.push(spawn('sh', ['-c', 'exec 3<>"$1"; exec sleep 60', 'sh', cfg], { stdio: 'ignore' })); await sleep(300); }
        const a = await spawnSvc({ dir }); // (starting must not hang on reading it either)
        try {
          assert.equal((await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell })).status, 200);
          const other = shell === 'zsh' ? 'bash' : 'zsh';
          const t0 = Date.now();
          const r = await fetch(`http://127.0.0.1:${a.port}/restart`, { method: 'POST', headers: { authorization: 'Bearer smoke2', 'content-type': 'application/json' }, body: JSON.stringify({ shell: other }), signal: AbortSignal.timeout(5000) }).catch((e) => { throw new Error(`held=${held}: /restart gave no answer (${e.name}): the service is blocked`); });
          assert.equal(r.status, 200); assert.ok(Date.now() - t0 < 4000);
          const h = await fetch(`http://127.0.0.1:${a.port}/health`, { headers: { authorization: 'Bearer smoke2' }, signal: AbortSignal.timeout(2000) });
          assert.equal(h.status, 200, `held=${held}: /health`);
          await until('config.json replaced by a regular file', async () => { try { const st = statSync(cfg); return st.isFile() && (st.mode & 0o777) === 0o600 && JSON.parse(readFileSync(cfg, 'utf8')).shell === other; } catch { return false; } }, 6000);
          assert.ok(!readdirSync(dir).some((n) => n.endsWith('.tmp')), 'no temp file left');
        } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
      }
    } finally { for (const h of holders) { try { h.kill('SIGKILL'); } catch { /* gone */ } } }
  });

  // More than 8 saved tabs: the excess is remembered in meta.json and never comes back as a "new" tab when a tab is closed.
  await step('saved commands: 401 without the token, validation, files 0600/0700, they survive a clean stop AND a kill -9, a corrupt file is set aside, no data dir = memory only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-saved-'));
    let a; let b; let c; let m;
    try {
      a = await spawnSvc({ dir });
      const raw = async (port, method, path, body, token = 'smoke2') => {
        const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, body });
        return { status: r.status, text: await r.text() };
      };
      for (const [method, path] of [['GET', '/saved'], ['POST', '/saved'], ['POST', '/saved/delete']]) {
        assert.equal((await raw(a.port, method, path, method === 'POST' ? '{}' : undefined, '')).status, 401, `${method} ${path} without a token`);
        assert.equal((await raw(a.port, method, path, method === 'POST' ? '{}' : undefined, 'wrong')).status, 401, `${method} ${path} with a wrong token`);
      }
      assert.deepEqual((await a.call('GET', '/saved')).json, { v: 1, persistent: true, commands: [], bad: 0 });
      assert.equal((await a.call('POST', '/saved', { name: '', command: 'x' })).status, 400);
      assert.equal((await a.call('POST', '/saved', { name: 'x', command: 5 })).status, 400);
      assert.equal((await a.call('POST', '/saved', { name: 'x', command: 'a\u001bb' })).status, 400);
      assert.equal((await a.call('POST', '/saved', { id: 'c000000000000', name: 'x', command: 'y' })).status, 404);
      assert.equal((await a.call('POST', '/saved/delete', { id: 'nope' })).status, 400);
      assert.equal((await raw(a.port, 'POST', '/saved', JSON.stringify({ name: 'big', command: 'x'.repeat(70_000) }))).status, 413, 'a body over 64 KB');
      assert.equal((await raw(a.port, 'PUT', '/saved', '{}')).status, 405);
      const r1 = await a.call('POST', '/saved', { name: 'deploy', command: 'ssh {{host}} "cd {{dir=/srv}} && ls"' });
      assert.equal(r1.status, 200);
      assert.equal(r1.json.persisted, true);
      const id1 = r1.json.item.id;
      assert.match(id1, /^c[0-9a-f]{12}$/);
      assert.equal((await a.call('POST', '/saved', { name: 'two', command: 'echo 2\necho 3' })).status, 200);
      assert.equal((await a.call('POST', '/saved', { id: id1, name: 'deploy v2', command: 'ssh {{host}} uptime' })).json.item.name, 'deploy v2');
      const folder = join(a.dir, 'saved-commands');
      assert.equal(statSync(folder).mode & 0o777, 0o700, 'folder is 0700');
      assert.equal(statSync(join(folder, 'saved.json')).mode & 0o777, 0o600, 'file is 0600');
      assert.equal(existsSync(join(a.dir, 'termblocks-state', 'saved.json')), false, 'termblocks-state is not touched by this feature');
      await stopClean(a.proc);
      b = await spawnSvc({ dir });
      const listed = (await b.call('GET', '/saved')).json;
      assert.deepEqual(listed.commands.map((x) => [x.name, x.command]), [['two', 'echo 2\necho 3'], ['deploy v2', 'ssh {{host}} uptime']], 'back after a clean stop');
      assert.equal((await b.call('POST', '/saved', { name: 'three', command: 'pwd' })).status, 200);
      b.proc.kill('SIGKILL'); // no chance to flush: the POST answered only after the write, so it must be there
      await new Promise((r) => b.proc.once('exit', r));
      c = await spawnSvc({ dir });
      assert.deepEqual((await c.call('GET', '/saved')).json.commands.map((x) => x.name), ['three', 'two', 'deploy v2'], 'back after kill -9');
      assert.equal((await c.call('POST', '/saved/delete', { id: listed.commands[0].id })).json.commands.length, 2);
      c.proc.kill('SIGKILL');
      await new Promise((r) => c.proc.once('exit', r));
      writeFileSync(join(folder, 'saved.json'), '{ this is not json', { mode: 0o600 });
      c = await spawnSvc({ dir });
      const bad = (await c.call('GET', '/saved')).json;
      assert.deepEqual([bad.commands.length, bad.bad], [0, 1], 'a corrupt file: empty list, reported');
      assert.ok(existsSync(join(folder, 'saved.json.bad')), 'kept as saved.json.bad');
      assert.equal((await c.call('GET', '/health')).status, 200);
      m = await spawnSvc({ dir: null });
      assert.equal((await m.call('GET', '/saved')).json.persistent, false);
      const rm = await m.call('POST', '/saved', { name: 'mem', command: 'echo mem' });
      assert.deepEqual([rm.status, rm.json.persisted, rm.json.persistent, rm.json.commands.length], [200, false, false, 1], 'memory only, and it says so');
    } finally { for (const x of [a, b, c, m]) if (x) { try { x.proc.kill('SIGKILL'); } catch { /* gone */ } } }
  });

  await step('full screen: enter/leave the alternate screen, raw bytes with replay, keys and resize reach the program, output before/after is kept, D recovers a program that died inside it', async () => {
    const prog = join(root, 'test/fixtures/altprog.mjs');
    const raw = async (id, from = 0, sid = '') => (await call('GET', `/raw?id=${id}&from=${from}${sid ? `&sessionId=${sid}` : ''}`)).json;
    const state = async () => (await call('GET', '/state?outs=0')).json;
    const readAll = async (id) => { let from = 0; let data = ''; for (;;) { const r = await raw(id, from); data += r.data; from = r.next; if (!r.more) return { data, r }; } };
    // 401 / 404 / 400 first
    for (const [m, p, b] of [['GET', '/raw?from=0'], ['POST', '/input', '{}'], ['POST', '/resize', '{}']]) {
      const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: m, headers: { 'content-type': 'application/json' }, body: b });
      assert.equal(r.status, 401, `${p} without a token`);
    }
    assert.equal((await call('GET', '/raw?sessionId=s999')).status, 404);
    assert.equal((await call('POST', '/input', { data: 'x', sessionId: 's999' })).status, 404);
    assert.equal((await call('POST', '/resize', { cols: 80, rows: 24, sessionId: 's999' })).status, 404);
    assert.equal((await call('POST', '/input', { data: 5 })).status, 400);
    assert.equal((await call('POST', '/input', { data: 'x'.repeat(70_000) })).status, 400);
    assert.equal((await call('POST', '/resize', { cols: 'a', rows: 1 })).status, 400);
    assert.equal((await call('GET', '/raw?from=-1')).status, 400);
    assert.equal((await call('GET', '/raw?from=abc')).status, 400);
    assert.equal((await call('GET', '/raw?id=zz')).status, 400);
    assert.equal((await raw(1)).active, false, 'no screen when nothing is running');
    // the program
    await call('POST', '/resize', { cols: 77, rows: 20 });
    const r = await call('POST', '/run', { cmd: `node '${prog}'` });
    assert.equal(r.status, 200);
    const id = r.json.id;
    await until('the program is in the alternate screen', async () => (await state()).blocks.find((b) => b.id === id)?.alt === true, 15000);
    let a = await readAll(id);
    assert.ok(a.data.startsWith('\x1b[?1049h') || a.data.includes('\x1b[?1049h'), 'the raw stream has the enter sequence');
    assert.match(a.data, /ALT-SCREEN 77x20/, 'the program drew at the shared size');
    assert.ok(!a.data.includes('BEFORE-ALT'), 'what came before the alternate screen is output, not part of the screen');
    assert.equal((await raw(id + 5)).active, false, 'a block that is not the one in the alternate screen: nothing');
    // replay: a reader that comes later (the panel was closed and opened) gets the whole screen again from 0, and "what is new" from an offset
    const again = await readAll(id);
    assert.equal(again.data, a.data, 'replay from the start is the same');
    assert.equal((await raw(id, a.r.next)).data, '', 'nothing new from the end');
    // keys reach the program, a resize of this session reaches it (SIGWINCH) without changing the shared size
    assert.equal((await call('POST', '/input', { data: 'a\x1b[A' })).status, 200);
    await until('the keys were seen', async () => /KEYS: 611b5b41/.test((await readAll(id)).data), 8000);
    assert.equal((await call('POST', '/resize', { cols: 61, rows: 19, alt: true, sessionId: 's999' })).status, 404);
    const rz = await call('POST', '/resize', { cols: 60, rows: 18, sessionId: (await call('GET', '/sessions')).json.initial });
    assert.equal(rz.status, 200);
    assert.equal(rz.json.alt, true);
    await until('the program redrew at 60x18', async () => /ALT-SCREEN 60x18/.test((await readAll(id)).data), 8000);
    const st = await state();
    assert.deepEqual([st.cols, st.rows], [77, 20], 'the shared size is untouched while a full-screen program has its own');
    assert.equal(st.blocks.find((b) => b.id === id).state, 'running');
    // leave: back to a normal block that kept what it printed before and after
    await call('POST', '/input', { data: 'q' });
    const done = await until('the block ended', async () => { const o = (await call('GET', `/out?id=${id}&from=0`)).json; return o.state === 'done' ? o : null; }, 8000);
    assert.equal(done.exit, 0);
    assert.equal(done.alt, false);
    assert.equal(done.fullscreen, true, 'it is remembered that it used the full screen');
    assert.match(done.data, /BEFORE-ALT/);
    assert.match(done.data, /AFTER-ALT/);
    assert.ok(!/ALT-SCREEN|KEYS:/.test(done.data), 'the screen itself is not in the output');
    assert.equal((await raw(id)).active, false, 'the screen is dropped');
    assert.match((await ran('stty size')).data, /20 77/, 'the pty is back at the shared size');
    const late = await call('POST', '/resize', { cols: 33, rows: 9, alt: true, sessionId: (await call('GET', '/sessions')).json.initial });
    assert.deepEqual([late.status, late.json.ignored], [200, true], 'a late resize from a terminal that is gone is ignored');
    assert.deepEqual([(await state()).cols, (await state()).rows], [77, 20], 'and never becomes the shared size');
    // a program that dies inside the alternate screen: D still takes the block back to normal
    const d = await call('POST', '/run', { cmd: `node '${prog}' --die` });
    await until('in the alternate screen again', async () => (await state()).blocks.find((b) => b.id === d.json.id)?.alt === true, 15000);
    await call('POST', '/input', { data: 'd' });
    const dead = await until('the block ended without a leave', async () => { const o = (await call('GET', `/out?id=${d.json.id}&from=0`)).json; return o.state === 'done' ? o : null; }, 8000);
    assert.equal(dead.alt, false);
    assert.equal((await raw(d.json.id)).active, false);
    assert.match((await ran('echo normal-again')).data, /normal-again/, 'and the next command is a normal block');
    assert.equal((await state()).busy, false);
    // a screen that keeps drawing is bounded (the raw buffer has a cap) and a leave right after a big burst is still seen
    const lg = await call('POST', '/run', { cmd: `node '${prog}' --long` });
    await until('drawing', async () => (await state()).blocks.find((b) => b.id === lg.json.id)?.alt === true, 15000);
    await sleep(1500);
    const big = await raw(lg.json.id, 0);
    assert.ok(big.total > 1000 && big.data.length <= 400_000, `total ${big.total}, page ${big.data.length}`);
    await call('POST', '/input', { data: 'q' });
    await until('left after the burst', async () => (await state()).blocks.find((b) => b.id === lg.json.id)?.state === 'done', 8000);
    assert.equal((await ran('echo ok')).exit, 0);
  });

  await step('request bodies are read as bytes: 413 (not a reset) past the limit, a multi-byte character split between two chunks stays whole, 32768 emoji in /input are fine', async () => {
    const http = await import('node:http');
    const post = (path, body, { split = 0 } = {}) => new Promise((resolve, reject) => {
      const buf = Buffer.from(body);
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': buf.length } }, (res) => {
        let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => resolve({ status: res.statusCode, text: t }));
      });
      req.on('error', reject);
      if (split > 0) { req.write(buf.subarray(0, split)); setTimeout(() => req.end(buf.subarray(split)), 150); } else req.end(buf);
    });
    // over the limit: an explicit 413, the connection is not reset (3 MB to /input, 100 KB to /resize, 3 MB to /run)
    for (const [path, body, label] of [['/input', JSON.stringify({ data: 'x', pad: 'y'.repeat(3_000_000) }), '/input 3 MB'], ['/resize', JSON.stringify({ cols: 80, rows: 24, pad: 'y'.repeat(100_000) }), '/resize 100 KB'], ['/run', JSON.stringify({ cmd: 'x', pad: 'y'.repeat(3_000_000) }), '/run 3 MB']]) {
      const r = await post(path, body);
      assert.equal(r.status, 413, label);
      assert.match(JSON.parse(r.text).error, /too large/, label);
    }
    // multi-byte characters: the body is cut in the MIDDLE of an emoji and of an accented letter; what is stored is exact (no U+FFFD)
    const name = 'caf\u00e9 \ud83d\ude00 \u65e5\u672c';
    const json = JSON.stringify({ name, command: 'echo \u00e9\ud83d\ude00' });
    const bytes = Buffer.from(json);
    const mid = bytes.indexOf(Buffer.from('\ud83d\ude00')) + 2; // inside the 4 bytes of the emoji
    const saved = await post('/saved', json, { split: mid });
    assert.equal(saved.status, 200, saved.text);
    const item = JSON.parse(saved.text).item;
    assert.equal(item.name, name);
    assert.equal(item.command, 'echo \u00e9\ud83d\ude00');
    assert.ok(!item.name.includes('\ufffd') && !item.command.includes('\ufffd'), 'no U+FFFD');
    await call('POST', '/saved/delete', { id: item.id });
    // 32768 emoji = 65 536 characters (the limit of /input), 131 072 bytes: accepted; one character more is 400
    const cat = await call('POST', '/run', { cmd: 'cat > /dev/null' });
    await sleep(500);
    assert.equal((await call('POST', '/input', { data: '\ud83d\ude00'.repeat(32768) })).status, 200);
    assert.equal((await call('POST', '/input', { data: 'x'.repeat(65537) })).status, 400);
    await call('POST', '/input', { data: '\x03' });
    await until('cat ended', async () => (await call('GET', `/out?id=${cat.json.id}&from=0`)).json.state === 'done', 8000);
    assert.equal((await call('GET', '/health')).status, 200);
  });

  // ---- a terminal that appears in the middle of a program (the panel reloaded), and a program that leaves and comes back between two reads -----------------------
  // A real xterm.js terminal (the headless build: same parser, same answers) is wired like the panel wires its own, through src/panel/altfeed.ts.
  const have = (cmd) => { try { execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }); return true; } catch { return false; } };
  const xtermHeadless = (await import('@xterm/headless')).default;
  const { createFeed, isAutoReply } = await import('../src/panel/altfeed.ts');
  const makeClient = (sid, { gate = true } = {}) => {
    const term = new xtermHeadless.Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    // wired like the panel (altterm.ts): on a new screen the terminal says its size again; during a replay only the automatic answers are held back
    const feed = createFeed(term, () => { if (c.fitted) void call('POST', '/resize', { cols: term.cols, rows: term.rows, alt: true, ...(sid ? { sessionId: sid } : {}) }); });
    const c = { fitted: false, term, feed, offset: 0, id: null, answered: 0, wouldHave: 0, stopped: false, queue: Promise.resolve() };
    term.onData((d) => { c.wouldHave++; if (gate && !feed.accepting() && isAutoReply(d)) return; c.answered++; c.queue = c.queue.then(() => call('POST', '/input', { data: d, ...(sid ? { sessionId: sid } : {}) })); });
    c.pump = async () => {
      const q = `/raw?from=${c.offset}${feed.gen() === null ? '' : `&gen=${feed.gen()}`}${c.id === null ? '' : `&id=${c.id}`}${sid ? `&sessionId=${sid}` : ''}`;
      const r = (await call('GET', q)).json;
      if (!r.active) return false;
      c.offset = feed.apply(r);
      await new Promise((res) => term.write('', res));
      return true;
    };
    c.fit = async (cols, rows) => { term.resize(cols, rows); c.fitted = true; await call('POST', '/resize', { cols, rows, alt: true, ...(sid ? { sessionId: sid } : {}) }); };
    c.screen = () => { const b = term.buffer.active; const out = []; for (let y = 0; y < term.rows; y++) out.push(b.getLine(y)?.translateToString(true) ?? ''); return out.join('\n'); };
    c.stop = () => { c.stopped = true; };
    c.loop = (async () => { while (!c.stopped) { await c.pump().catch(() => false); await sleep(40); } })();
    return c;
  };
  await step('a terminal that appears in the middle of a program replays it WITHOUT answering the old queries again (DA/CPR asked once, answered once, also after a reload)', async () => {
    const prog = join(root, 'test/fixtures/altprog.mjs');
    const state = async () => (await call('GET', '/state?outs=0')).json;
    const r = await call('POST', '/run', { cmd: `node '${prog}' --query` });
    const id = r.json.id;
    await until('in the alternate screen', async () => (await state()).blocks.find((b) => b.id === id)?.alt === true, 15000);
    const live = makeClient(null);
    await until('answered live: DA: 1 CPR: 1', async () => /DA: 1 CPR: 1/.test(live.screen()), 8000);
    assert.equal(live.answered, 2, 'the live terminal answered the two queries');
    live.stop(); await live.loop; await live.queue;
    // the panel is reloaded: a new terminal replays everything from the start
    const gated = makeClient(null);
    await until('replayed', async () => /ALT-SCREEN/.test(gated.screen()) && /DA: 1 CPR: 1/.test(gated.screen()), 8000);
    await sleep(600);
    assert.equal(gated.wouldHave, 2, 'the replay made the terminal answer again…');
    assert.equal(gated.answered, 0, '…and none of it was sent to the program');
    gated.stop(); await gated.loop;
    assert.match((await call('GET', `/raw?id=${id}&from=0`)).json.data, /\x1b\[c/, 'the queries are still in the raw stream');
    const naive = makeClient(null, { gate: false }); // what the panel did before: it sends the replay's answers
    await sleep(1200);
    naive.stop(); await naive.loop; await naive.queue;
    console.log(`       replay after a reload: with the gate ${gated.answered} answers reached the program, without it ${naive.answered}`);
    assert.equal(naive.answered, 2, 'without the gate the replay sends 2 stray answers');
    await until('the program counted them', async () => /DA: 2 CPR: 2/.test(((await call('GET', `/raw?id=${id}&from=0`)).json.data.match(/DA: \d CPR: \d/g) ?? []).at(-1) ?? ''), 8000);
    await call('POST', '/input', { data: 'q' });
    await until('left', async () => (await state()).blocks.find((b) => b.id === id)?.state === 'done', 8000);
  });
  await step('a program that leaves the alternate screen and comes back between two reads (a new generation): the reader starts over and the second screen arrives', async () => {
    const prog = join(root, 'test/fixtures/altprog.mjs');
    const state = async () => (await call('GET', '/state?outs=0')).json;
    const r = await call('POST', '/run', { cmd: `node '${prog}' --reenter` });
    const id = r.json.id;
    await until('in the alternate screen', async () => (await state()).blocks.find((b) => b.id === id)?.alt === true, 15000);
    await until('the big screen is written', async () => (await call('GET', `/raw?id=${id}&from=0`)).json.total > 30000, 8000);
    let from = 0; let gen = null; let first;
    for (;;) { const x = (await call('GET', `/raw?id=${id}&from=${from}${gen === null ? '' : `&gen=${gen}`}`)).json; first ??= x; gen = x.gen; from = x.next; if (!x.more) break; }
    assert.ok(from > 30000, `the reader holds an offset of ${from}`);
    await call('POST', '/input', { data: 'r' }); // leave and enter again at once: the buffer of the new entry is tiny
    await until('a new generation', async () => (await call('GET', `/raw?id=${id}&from=${from}&gen=${gen}`)).json.gen !== gen, 8000);
    const x = (await call('GET', `/raw?id=${id}&from=${from}&gen=${gen}`)).json;
    assert.equal(x.reset, true, 'the old offset means nothing: reset');
    assert.equal(x.from, 0);
    assert.ok(x.total < from, `the new buffer is shorter (${x.total}) than the reader's offset (${from})`);
    const all = (await call('GET', `/raw?id=${id}&from=0&gen=${x.gen}`)).json;
    assert.match(all.data, /SCREEN-TWO/, 'the second screen is there');
    assert.ok(!all.data.includes('BIG '), 'and the first is not');
    assert.equal((await call('GET', `/raw?id=${id}&from=${from + 5}`)).json.reset, true, 'even a reader that does not know a generation is reset when it is ahead of everything');
    // the same through a terminal: it ends up showing the second screen only
    const term = makeClient(null);
    await until('shows the second screen', async () => /SCREEN-TWO/.test(term.screen()) && !/BIG/.test(term.screen()), 8000);
    term.stop(); await term.loop;
    await call('POST', '/input', { data: 'q' });
    await until('left', async () => (await state()).blocks.find((b) => b.id === id)?.state === 'done', 8000);
  });
  await step('a program that leaves and enters the alternate screen again keeps the size the panel asked for: pty (what the program reports) == the terminal, with and without the panel resending it', async () => {
    const prog = join(root, 'test/fixtures/altprog.mjs');
    const state = async () => (await call('GET', '/state?outs=0')).json;
    const lastSize = async (id, gen) => { const d = (await call('GET', `/raw?id=${id}&from=0${gen ? `&gen=${gen}` : ''}`)).json; return { gen: d.gen, size: ((d.data.match(/ALT-SCREEN \d+x\d+/g) ?? []).at(-1) ?? '').replace('ALT-SCREEN ', ''), two: /SCREEN-TWO/.test(d.data) }; };
    // (a) the service alone: the panel sent 60x18 once, the program leaves and comes back; the new entry must not start at the shared size (77x20)
    await call('POST', '/resize', { cols: 77, rows: 20 });
    const a = await call('POST', '/run', { cmd: `node '${prog}' --reenter` });
    await until('in the alternate screen', async () => (await state()).blocks.find((b) => b.id === a.json.id)?.alt === true, 15000);
    assert.equal((await call('POST', '/resize', { cols: 60, rows: 18, alt: true })).status, 200);
    await until('program at 60x18', async () => (await lastSize(a.json.id)).size === '60x18', 8000);
    const gen1 = (await lastSize(a.json.id)).gen;
    await call('POST', '/input', { data: 'r' });
    await until('second entry drawn', async () => { const x = await lastSize(a.json.id); return x.gen !== gen1 && x.two; }, 8000);
    await sleep(500);
    const after = await lastSize(a.json.id);
    console.log(`       leave + enter again, no resend from the panel: the program reports ${after.size} (asked 60x18, shared 77x20)`);
    assert.equal(after.size, '60x18', 'the new entry starts at the size the panel asked for, not the shared one');
    await call('POST', '/input', { data: 'q' });
    await until('left', async () => (await state()).blocks.find((b) => b.id === a.json.id)?.state === 'done', 8000);
    { const sz = (await ran('stty size')).data.trim(); assert.equal(sz, '20 77', `the shared size is back after the command (stty size says ${sz})`); }
    // (b) with a terminal like the panel's: after leave + enter its rows/cols == what the program reports
    const b = await call('POST', '/run', { cmd: `node '${prog}' --reenter` });
    await until('in the alternate screen again', async () => (await state()).blocks.find((x) => x.id === b.json.id)?.alt === true, 15000);
    const term = makeClient(null);
    await term.fit(66, 22);
    await until('program at 66x22', async () => (await lastSize(b.json.id)).size === '66x22', 8000);
    await call('POST', '/input', { data: 'r' });
    await until('second screen on the terminal', async () => /SCREEN-TWO/.test(term.screen()), 8000);
    await sleep(800);
    const prog2 = await lastSize(b.json.id);
    const tsz = `${term.term.cols}x${term.term.rows}`;
    console.log(`       after leave + enter: terminal ${tsz}, program/pty ${prog2.size}`);
    assert.equal(prog2.size, tsz, 'the pty and the terminal agree');
    term.stop(); await term.loop;
    await call('POST', '/input', { data: 'q' });
    await until('left', async () => (await state()).blocks.find((x) => x.id === b.json.id)?.state === 'done', 8000);
    await call('POST', '/resize', { cols: 77, rows: 20 });
  });
  await step('vim: a reload (a new terminal replaying the stream) in the middle of an editing session loses nothing: `x:wq` still edits the file (without the gate it did not: the numbers are printed)', async () => {
    if (!have('vim')) { console.log('       (vim not installed: skipped)'); return; }
    const work = mkdtempSync(join(tmpdir(), 'termblocks-smoke-vimreload-'));
    const attempt = async (gate) => {
      const f = join(work, `f-${gate}.txt`);
      writeFileSync(f, 'hello\nworld\n');
      const r = await call('POST', '/run', { cmd: `vim -u NONE -N -n -i NONE '${f}'` });
      const id = r.json.id;
      await until('vim on the screen', async () => (await call('GET', '/state?outs=0')).json.blocks.find((b) => b.id === id)?.alt === true, 15000);
      const a = makeClient(null);
      await until('vim drawn (live terminal)', async () => /hello/.test(a.screen()), 10000);
      await sleep(800); // vim's own start-up queries have been answered by the live terminal
      a.stop(); await a.loop; await a.queue;
      const b = makeClient(null, { gate }); // the panel is reloaded in the middle of the session
      await until('replayed', async () => /hello/.test(b.screen()), 10000);
      await sleep(800);
      await b.queue;
      await call('POST', '/input', { data: 'x' }); await sleep(150); // the user types `x:wq`
      await call('POST', '/input', { data: ':wq\r' });
      b.stop(); await b.loop;
      await until('vim exited', async () => (await call('GET', `/out?id=${id}&from=0`)).json.state === 'done', 10000);
      return { text: readFileSync(f, 'utf8'), stray: b.answered };
    };
    const good = await attempt(true);
    assert.equal(good.stray, 0, 'no stray answers reached vim');
    assert.equal(good.text, 'ello\nworld\n', 'x deleted exactly one character');
    const bad = await attempt(false);
    console.log(`       vim after a reload: with the gate ${good.stray} stray answers, file ${JSON.stringify(good.text)}; without it ${bad.stray} stray answers, file ${JSON.stringify(bad.text)}`);
  });

  await step('the shells of this machine are listed, and zsh asked for where it is not installed starts bash (a container image without zsh)', async () => {
    const hasZsh = (() => { try { execFileSync('sh', ['-c', 'command -v zsh'], { stdio: 'ignore' }); return true; } catch { return false; } })();
    const a = await spawnSvc({ home: mkdtempSync(join(tmpdir(), 'termblocks-smoke-shells-')) });
    try {
      assert.equal((await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell: 'zsh' })).status, 200);
      await until('shell ready', async () => (await a.call('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 60000);
      const sess = (await a.call('GET', '/sessions')).json.sessions[0];
      assert.ok(Array.isArray(sess.shells) && sess.shells.includes('bash'), `shells ${JSON.stringify(sess.shells)}`);
      assert.equal(sess.shells.includes('zsh'), hasZsh);
      assert.equal(sess.shell, hasZsh ? 'zsh' : 'bash', hasZsh ? 'zsh is there: zsh' : 'zsh asked for, not installed: bash');
      const r = await a.call('POST', '/run', { cmd: 'echo $0 $BASH_VERSION$ZSH_VERSION' });
      const out = await until('ran', async () => { const o = (await a.call('GET', `/out?id=${r.json.id}&from=0`)).json; return o.state === 'done' ? o : null; });
      assert.equal(out.exit, 0);
      assert.match(out.data, hasZsh ? /zsh/ : /bash/);
      if (process.platform === 'linux') { // no LANG in the service's environment (a container): the shell must still speak UTF-8
        const l = await a.call('POST', '/run', { cmd: 'locale charmap; printf "%s\\n" "é日本"' });
        const lo = await until('locale', async () => { const o = (await a.call('GET', `/out?id=${l.json.id}&from=0`)).json; return o.state === 'done' ? o : null; });
        assert.match(lo.data, /UTF-8/); assert.match(lo.data, /é日本/);
      }
      console.log(`       shells here: ${sess.shells.join(', ')}; asked zsh, got ${sess.shell}`);
    } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
  });
  await step('a program killed in raw mode inside the alternate screen (kill -9) does not leave the tty raw: Ctrl-C still interrupts the next command, twice in a row', async () => {
    const prog = join(root, 'test/fixtures/altprog.mjs');
    const state = async () => (await call('GET', '/state?outs=0')).json;
    for (let round = 0; round < 2; round++) {
      const d = await call('POST', '/run', { cmd: `node '${prog}' --die` });
      await until('in the alternate screen', async () => (await state()).blocks.find((b) => b.id === d.json.id)?.alt === true, 15000);
      await call('POST', '/input', { data: 'd' }); // SIGKILL inside raw mode: nobody restores the terminal
      await until('the block ended', async () => (await state()).blocks.find((b) => b.id === d.json.id)?.state === 'done', 8000);
      const sl = await call('POST', '/run', { cmd: 'sleep 30' });
      await until('sleep running', async () => (await state()).blocks.find((b) => b.id === sl.json.id)?.state === 'running', 8000);
      await sleep(500); // (the program is really running: a ^C a few ms after the start marker can hit the shell before it has forked, as in any terminal)
      await call('POST', '/input', { data: '\x03' });
      const b = await until(`Ctrl-C reached sleep (round ${round}: ${JSON.stringify((await state()).blocks.at(-1)).slice(0, 160)})`, async () => { const o = (await call('GET', `/out?id=${sl.json.id}&from=0`)).json; return o.state === 'done' ? o : null; }, 5000);
      assert.notEqual(b.exit, 0, `round ${round}: sleep was interrupted`);
    }
    assert.match((await ran('echo prompt-fine')).data, /prompt-fine/);
  });

  // Real programs, when the machine has them (skipped, and said so, when not): less on a file, `git log` through less, vim. Each one must enter the alternate screen,
  // draw something, accept keys through /input and leave cleanly, and the block must be a normal one again with the shell usable. PAGER stays "cat" (see README).
  await step('full screen with real programs: less, git log | less, vim (when installed)', async () => {
    const work = mkdtempSync(join(tmpdir(), 'termblocks-smoke-fs-'));
    writeFileSync(join(work, 'f.txt'), Array.from({ length: 300 }, (_, i) => `line ${i} of the file`).join('\n') + '\n');
    const drive = async (name, cmd, check, keys) => {
      const r = await call('POST', '/run', { cmd });
      assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.json)}`);
      const id = r.json.id;
      await until(`${name} in the alternate screen`, async () => (await call('GET', '/state?outs=0')).json.blocks.find((b) => b.id === id)?.alt === true, 15000);
      let from = 0; let data = '';
      await until(`${name} drew something`, async () => { const x = (await call('GET', `/raw?id=${id}&from=${from}`)).json; data += x.data; from = x.next; return check.test(data); }, 8000);
      for (const k of keys) { await call('POST', '/input', { data: k }); await sleep(250); }
      const done = await until(`${name} left`, async () => { const o = (await call('GET', `/out?id=${id}&from=0`)).json; return o.state === 'done' ? o : null; }, 10000);
      assert.equal(done.alt, false, `${name}: back to a normal block`);
      assert.equal(done.fullscreen, true);
      assert.equal((await call('GET', `/raw?id=${id}`)).json.active, false);
      assert.equal((await call('GET', '/state?outs=0')).json.busy, false);
      return done;
    };
    if (have('less')) {
      const a = await drive('less', `echo before-less; LESSHISTFILE=- less -R '${join(work, 'f.txt')}'; echo after-less`, /line 0 of the file/, [' ', 'G', 'q']);
      assert.match(a.data, /before-less/); assert.match(a.data, /after-less/);
      if (have('git')) {
        const repo = join(work, 'repo');
        execFileSync('sh', ['-c', `mkdir '${repo}' && cd '${repo}' && git init -q && for i in 1 2 3 4 5; do echo $i > f && git add f && git -c user.name=t -c user.email=t@t commit -q -m "commit $i"; done`], { env: { PATH: process.env.PATH, HOME: work } });
        const g = await drive('git log', `cd '${repo}' && LESS=R LESSHISTFILE=- GIT_PAGER=less git log; echo after-git`, /commit 5/, ['j', 'q']);
        assert.match(g.data, /after-git/);
      }
    } else console.log('       (less not installed: skipped)');
    if (have('vim')) {
      const v = await drive('vim', `echo before-vim; vim -u NONE -N -n -i NONE '${join(work, 'f.txt')}'; echo after-vim`, /line 0 of the file/, ['Gdd', ':q!\r']);
      assert.match(v.data, /before-vim/); assert.match(v.data, /after-vim/);
    } else console.log('       (vim not installed: skipped)');
    assert.match((await ran('echo shell-fine')).data, /shell-fine/);
  });

  await step('9 saved tabs: 8 restored, the 9th stays in the overflow; closing a tab and restarting does not bring it back; a crash survivor is adopted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-overflow-'));
    const d = join(dir, 'termblocks-state'); mkdirSync(d, { mode: 0o700 });
    const { serializeSession, serializeMeta, sessionFile } = await import('../src/core/persist.ts');
    const sessionDoc = (id) => serializeSession({ id, shellName: shell, cwd: tmpdir(), nextId: 2, ran: true, blocks: [{ id: 1, cmd: `echo ${id}`, cwd: tmpdir(), state: 'done', exit: 0, startedAt: 1, endedAt: 2, out: `${id}\n`, truncated: false, fullscreen: false }] }, 8, 5000);
    for (let i = 1; i <= 9; i++) writeFileSync(join(d, sessionFile(`s${i}`)), sessionDoc(`s${i}`), { mode: 0o600 });
    writeFileSync(join(d, 'meta.json'), serializeMeta({ store: 4242, seq: 9, order: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'], initial: 's1', savedAt: 1 }), { mode: 0o600 });
    const ids = (j) => j.sessions.map((x) => x.sessionId);
    const a = await spawnSvc({ dir });
    let b = null; let c = null;
    try {
      const j1 = (await a.call('GET', '/sessions')).json;
      assert.deepEqual([ids(j1).length, j1.restore.ignoredIds, j1.restore.newlyIgnored], [8, ['s9'], 1]);
      assert.equal((await a.call('POST', '/close', { sessionId: 's2', force: true })).status, 200);
      await until('meta written with the overflow', async () => { const m = parseMeta(readFileSync(join(d, 'meta.json'), 'utf8')); return m && !m.order.includes('s2') && JSON.stringify(m.overflow) === '["s9"]'; }, 6000);
      await stopClean(a.proc);
      b = await spawnSvc({ dir });
      const j2 = (await b.call('GET', '/sessions')).json;
      assert.deepEqual(ids(j2), ['s1', 's3', 's4', 's5', 's6', 's7', 's8'], 'seven tabs: room for one more, and s9 does NOT come back');
      assert.deepEqual([j2.restore.ignoredIds, j2.restore.newlyIgnored, j2.restore.adopted], [['s9'], 0, []]);
      assert.ok(existsSync(join(d, 'session-s9.json')), 'its file was left alone');
      const fresh = (await b.call('POST', '/sessions', { cwd: tmpdir() })).json.sessionId;
      assert.equal(Number(fresh.slice(1)), 10, 'a new tab never reuses the overflow id (9) or a closed one');
      assert.equal((await b.call('POST', '/close', { sessionId: fresh, force: true })).status, 200); // back to 7 tabs: there is room again
      await until('meta lists 7 and still the overflow', async () => { const m = parseMeta(readFileSync(join(d, 'meta.json'), 'utf8')); return m && m.order.length === 7 && JSON.stringify(m.overflow) === '["s9"]'; }, 6000);
      await stopClean(b.proc);
      // a crash survivor: a valid file the meta does not list and that is not in the overflow
      writeFileSync(join(d, sessionFile('s11')), sessionDoc('s11'), { mode: 0o600 });
      c = await spawnSvc({ dir });
      const j3 = (await c.call('GET', '/sessions')).json;
      assert.ok(ids(j3).includes('s11') && !ids(j3).includes('s9'), 's11 adopted, s9 still not');
      assert.deepEqual(j3.restore.adopted, ['s11']);
    } finally { for (const x of [a, b, c]) if (x) { try { x.proc.kill('SIGKILL'); } catch { /* gone */ } } }
  });

  // ---- Tab completion ---------------------------------------------------------------------------------------
  // A temporary HOME and project folder, made by this test: `cd ~/co`, `./scr`, `gi`; aliases/functions/builtins come from the shell
  // itself (announced by its prompt hook, never shown); a removed folder; bad requests.
  await step('Tab completion: cd ~/co, ./scr, gi (PATH, alias, function, builtin from the shell), nothing of the snapshot in any block, per-tab, 400/401/404', async () => {
    const home = mkdtempSync(join(tmpdir(), 'termblocks-smoke-tab-'));
    for (const d of ['code/proj', 'work/scripts', 'Documents']) mkdirSync(join(home, d), { recursive: true });
    writeFileSync(join(home, 'work', 'scr.txt'), '');
    const bin = join(home, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'gitsmoke'), '#!/bin/sh\necho gitsmoke\n', { mode: 0o755 });
    writeFileSync(join(bin, 'gi-notexec'), 'x\n', { mode: 0o644 });
    // A login shell on Debian/Ubuntu (/etc/profile) REPLACES the PATH it was started with, and the completion uses the shell's own PATH (its snapshot): put the folder back in the login files.
    for (const f of ['.bash_profile', '.zprofile']) writeFileSync(join(home, f), `PATH="${bin}:$PATH"\n`);
    const work = join(home, 'work');
    const a = await spawnSvc({ home, env: { PATH: `${bin}:${process.env.PATH}` } });
    const raw = (method, path, body, auth = 'Bearer smoke2') => fetch(`http://127.0.0.1:${a.port}${path}`, { method, headers: { ...(auth ? { authorization: auth } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    const comp = async (line, sessionId, cursor = line.length) => { const t0 = Date.now(); const r = await a.call('POST', '/complete', { line, cursor, ...(sessionId ? { sessionId } : {}) }); return { ...r, ms: Date.now() - t0 }; };
    const names = (r) => r.json.items.map((i) => `${i.kind}:${i.text}`);
    try {
      assert.equal((await a.call('POST', '/attach', { cwd: work, cols: 90, rows: 24, shell })).status, 200);
      await until('shell ready', async () => (await a.call('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 60000);
      const sid = (await a.call('GET', '/sessions')).json.initial;
      const run = async (cmd) => { const r = await a.call('POST', '/run', { cmd, sessionId: sid }); assert.equal(r.status, 200, JSON.stringify(r.json)); return until(`block ${r.json.id}`, async () => { const o = (await a.call('GET', `/out?id=${r.json.id}&from=0&sessionId=${sid}`)).json; return o.state === 'done' ? o : null; }); };

      // the three acceptance cases
      const c1 = await comp('cd ~/co');
      assert.deepEqual([c1.status, names(c1), c1.json.replaceFrom, c1.json.replaceTo, c1.json.common, c1.json.partial], [200, ['dir:~/code/'], 3, 7, '~/code/', false]);
      const c2 = await comp('./scr');
      assert.deepEqual([names(c2), c2.json.common], [['dir:./scripts/'], './scripts/'], 'scr.txt is not a program');
      const c3 = await until('commands for gi', async () => { const r = await comp('gi'); return names(r).includes('cmd:gitsmoke') ? r : null; }, 10000);
      assert.ok(!names(c3).includes('cmd:gi-notexec'), 'a file without the executable bit is not a command');
      let hasGit = false; try { execFileSync('sh', ['-c', 'command -v git'], { stdio: 'ignore' }); hasGit = true; } catch { /* no git here */ }
      if (hasGit) assert.ok(names(c3).some((n) => n === 'cmd:git' || n === 'alias:git' || n === 'func:git'), `git among ${names(c3)}`);
      assert.ok(c1.ms < 1500 && c2.ms < 1500 && c3.ms < 1500, `slow: ${c1.ms} ${c2.ms} ${c3.ms}`);

      // what the shell announces: aliases, functions, builtins (wait for the prompt after the command that defines them)
      await run("alias gizmo-alias='echo alias'");
      await run('gizzy-fn() { :; }');
      const c4 = await until('alias and function announced', async () => { const r = await comp('gi'); return names(r).includes('alias:gizmo-alias') && names(r).includes('func:gizzy-fn') ? r : null; }, 10000);
      assert.ok(names(c4).includes('cmd:gitsmoke'));
      assert.ok(names(await comp('pw')).includes('builtin:pwd'), 'builtins come from the shell');
      assert.ok(names(await comp('ec')).includes('builtin:echo'));
      assert.deepEqual(names(await comp('echo 1; gizm')), ['alias:gizmo-alias'], 'a command name after ;');
      assert.deepEqual(names(await comp('sudo gizm')), ['alias:gizmo-alias'], 'and after sudo');
      assert.deepEqual(names(await comp('echo gizm')), [], 'an argument is a path, not a command');

      // nothing of it is ever shown: no block holds an escape sequence or the snapshot text, and a normal command still works
      const echoed = await run('echo still-fine');
      assert.equal(echoed.data.trim(), 'still-fine');
      const all = (await a.call('GET', `/state?sessionId=${sid}`)).json;
      for (const b of all.blocks) {
        const o = (await a.call('GET', `/out?id=${b.id}&from=0&sessionId=${sid}`)).json.data;
        assert.ok(!/\x1b\]|133;X|gizmo-alias|gizzy-fn/.test(o.replace(/gizmo-alias='echo alias'|gizzy-fn\(\)/g, '')), `block ${b.id} shows part of the snapshot: ${JSON.stringify(o.slice(0, 80))}`);
      }
      assert.ok(!/133;X/.test(all.diag.startup), 'nor does the startup text');

      // a tab has its own shell, so its own names; a restarted shell announces anew and forgets the old aliases
      const s2 = (await a.call('POST', '/sessions', { cwd: work, shell })).json.sessionId;
      await until('second shell ready', async () => (await a.call('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 60000);
      const c5 = await until('second tab announced', async () => { const r = await comp('pw', s2); return names(r).includes('builtin:pwd') ? r : null; }, 10000);
      assert.ok(c5.json.items.length >= 1);
      assert.ok(!names(await comp('gizm', s2)).includes('alias:gizmo-alias'), 'the other tab does not know that alias');
      assert.ok(names(await comp('gizm', sid)).includes('alias:gizmo-alias'));
      assert.equal((await a.call('POST', '/restart', { sessionId: sid, cwd: work })).status, 200);
      await until('restarted shell ready', async () => (await a.call('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 60000);
      await until('restarted shell announced', async () => names(await comp('pw', sid)).includes('builtin:pwd'), 10000);
      assert.ok(!names(await comp('gizm', sid)).includes('alias:gizmo-alias'), 'the old alias is gone with the old shell');

      // the folder the shell is in now: cd moves it; a folder that was removed falls back to the project folder (the one /attach got)
      await run('cd ~/code');
      assert.deepEqual(names(await comp('ls pr')), ['dir:proj/'], 'relative names are looked up in the session\'s current folder');
      await run('mkdir ../gone && cd ../gone && rmdir ../gone');
      assert.deepEqual(names(await comp('ls scr')), ['file:scr.txt', 'dir:scripts/'], 'the folder is gone: the project folder is used');
      assert.deepEqual(names(await comp('ls ~/Doc')), ['dir:~/Documents/']);

      // bad requests
      const bad = async (body, what) => { const r = await raw('POST', '/complete', body); assert.equal(r.status, 400, `${what}: ${r.status}`); };
      await bad({ line: 'ls', cursor: -1 }, 'negative cursor');
      await bad({ line: 'ls', cursor: 3 }, 'cursor past the end');
      await bad({ line: 'ls', cursor: 1.5 }, 'fractional cursor');
      await bad({ line: 'ls', cursor: '1' }, 'cursor as text');
      await bad({ line: 'ls' }, 'no cursor');
      await bad({ cursor: 0 }, 'no line');
      await bad({ line: 5, cursor: 0 }, 'line not text');
      await bad({ line: 'x'.repeat(8001), cursor: 0 }, 'line too long');
      assert.equal((await raw('POST', '/complete', { line: 'x'.repeat(8000), cursor: 8000 })).status, 200, '8000 characters are fine');
      assert.equal((await raw('POST', '/complete', { line: 'ls', cursor: 2 }, null)).status, 401, 'no token');
      assert.equal((await raw('POST', '/complete', { line: 'ls', cursor: 2 }, 'Bearer wrong')).status, 401, 'wrong token');
      assert.equal((await comp('ls', 's999')).status, 404, 'unknown session');
      assert.equal((await raw('GET', '/health')).status, 200, 'the service is fine after all that');
      await stopClean(a.proc); // (a clean stop: no relay or shell of this service is left either)
    } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
  });

  // ---- git context line ---------------------------------------------------------------------------------------
  // Temporary repositories only; no global or system git config; a bare repository as the "remote" so ahead/behind are real.
  const GENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const G = (cwd, ...a) => execFileSync('git', ['-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...a], { cwd, env: GENV, stdio: 'ignore' });
  const gitSession = async (svcOpts) => { // a service + its first session, ready (a temporary HOME: the owner's rc files would redraw the prompt and refresh the cache)
    const a = await spawnSvc({ home: mkdtempSync(join(tmpdir(), 'termblocks-smoke-githome-')), ...svcOpts });
    assert.equal((await a.call('POST', '/attach', { cwd: tmpdir(), cols: 90, rows: 24, shell })).status, 200);
    await until('shell ready', async () => (await a.call('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 60000);
    const sid = (await a.call('GET', '/sessions')).json.initial;
    const run = async (cmd) => { const r = await a.call('POST', '/run', { cmd, sessionId: sid }); assert.equal(r.status, 200, JSON.stringify(r.json)); return until(`block ${r.json.id}`, async () => { const o = (await a.call('GET', `/out?id=${r.json.id}&from=0&sessionId=${sid}`)).json; return o.state === 'done' ? o : null; }, 30000); };
    const gitNow = async () => { const t0 = Date.now(); const r = await a.call('GET', `/git?sessionId=${sid}`); assert.equal(r.status, 200, JSON.stringify(r.json)); return { ...r.json, ms: Date.now() - t0 }; };
    return { a, sid, run, gitNow };
  };
  const pickGit = (g) => [g.repo, g.branch, g.upstream, g.ahead, g.behind, g.modified, g.untracked, g.conflicts];

  await step('GET /git: branch, upstream, ahead/behind, modified/new (zsh/bash `cd` into a temp repo); the service\'s GIT_DIR is ignored; cache 2 s; a finished command refreshes it; outside a repo; 401/404', async () => {
    const root = mkdtempSync(join(tmpdir(), 'termblocks-smoke-git-'));
    const bare = join(root, 'remote.git'); const w1 = join(root, 'work one'); const w2 = join(root, 'other');
    G(root, 'init', '-q', '--bare', bare); G(root, 'clone', '-q', bare, w1);
    writeFileSync(join(w1, 'a.txt'), '1\n'); G(w1, 'add', '.'); G(w1, 'commit', '-qm', 'one'); G(w1, 'push', '-q', '-u', 'origin', 'main');
    G(root, 'clone', '-q', bare, w2); writeFileSync(join(w2, 'r.txt'), 'r\n'); G(w2, 'add', '.'); G(w2, 'commit', '-qm', 'remote'); G(w2, 'push', '-q');
    writeFileSync(join(w1, 'l.txt'), 'l\n'); G(w1, 'add', '.'); G(w1, 'commit', '-qm', 'local'); G(w1, 'fetch', '-q');
    writeFileSync(join(w1, 'a.txt'), 'changed\n'); writeFileSync(join(w1, 'new.txt'), 'n\n');
    const plain = mkdtempSync(join(tmpdir(), 'termblocks-smoke-nogit-'));
    // the service's own environment points git at nonsense: it must be ignored
    const { a, sid, run, gitNow } = await gitSession({ env: { ...GENV, GIT_DIR: '/nonexistent/.git', GIT_WORK_TREE: '/nonexistent' } });
    try {
      assert.deepEqual((await gitNow()).repo, false, 'the shell starts in a plain folder');
      await run(`cd '${w1}'`);
      const g1 = await gitNow();
      assert.deepEqual(pickGit(g1), [true, 'main', 'origin/main', 1, 1, 1, 1, 0], JSON.stringify(g1));
      assert.ok(g1.ms < 1500, `${g1.ms} ms`);
      // changed behind the service's back: the answer of the last 2 s is kept, then it is new
      writeFileSync(join(w1, 'new2.txt'), 'n2\n');
      assert.equal((await gitNow()).untracked, 1, 'cached');
      await sleep(2300);
      assert.equal((await gitNow()).untracked, 2, 'after 2 s it asks git again');
      // a command in the shell that changes the repository: the line is right at once, no waiting
      await run('unset GIT_DIR GIT_WORK_TREE; git add -A'); // (the nonsense GIT_DIR is in the shell's environment too: only the service must ignore it)
      const g3 = await gitNow();
      assert.deepEqual([g3.modified, g3.untracked], [3, 0], JSON.stringify(g3));
      await run(`cd '${plain}'`);
      assert.deepEqual(await gitNow().then((g) => g.repo), false, 'outside a repository nothing is reported');
      await run(`cd '${join(w1)}'`);
      assert.equal((await gitNow()).repo, true);
      // a folder that was removed under the shell
      await run(`mkdir '${plain}/gone' && cd '${plain}/gone' && rmdir '${plain}/gone'`);
      assert.equal((await gitNow()).repo, false);
      assert.equal((await a.call('GET', '/git?sessionId=s999')).status, 404, 'unknown session');
      const noTok = await fetch(`http://127.0.0.1:${a.port}/git?sessionId=${sid}`);
      assert.equal(noTok.status, 401, 'no token');
      assert.equal((await fetch(`http://127.0.0.1:${a.port}/git?sessionId=${sid}`, { headers: { authorization: 'Bearer wrong' } })).status, 401);
      // the folder never comes from the request
      assert.equal((await a.call('GET', `/git?sessionId=${sid}&cwd=${encodeURIComponent(w1)}`)).json.repo, false, 'a cwd in the query is ignored');
      await stopClean(a.proc);
    } finally { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
  });

  await step('GET /git without git in the service\'s PATH, and with a git that never answers: { repo: false } quietly, within ~1.2 s, no process left, the service keeps answering', async () => {
    const root = mkdtempSync(join(tmpdir(), 'termblocks-smoke-git2-'));
    const repo = join(root, 'repo'); mkdirSync(repo);
    G(repo, 'init', '-q'); writeFileSync(join(repo, 'f'), '1'); G(repo, 'add', '.'); G(repo, 'commit', '-qm', 'c');
    // (1) no git at all in the PATH the service has
    const empty = mkdtempSync(join(tmpdir(), 'termblocks-smoke-nopath-'));
    const none = await gitSession({ env: { ...GENV, PATH: empty } });
    try {
      await none.run(`cd '${repo}'`);
      const g = await none.gitNow();
      assert.equal(g.repo, false);
      assert.deepEqual(Object.keys(g).sort(), ['ms', 'repo'], 'no error field, nothing for the panel to show');
      assert.equal((await none.run('echo shell-still-works')).data.trim(), 'shell-still-works');
      await stopClean(none.a.proc);
    } finally { try { none.a.proc.kill('SIGKILL'); } catch { /* gone */ } }
    // (2) a git that sleeps (the number is made up at run time, so no command line that merely mentions it is taken for a leftover)
    const n = 30_000 + (process.pid % 9000);
    const fake = mkdtempSync(join(tmpdir(), 'termblocks-smoke-fakegit-'));
    writeFileSync(join(fake, 'git'), `#!/bin/sh\nsleep ${n} &\nsleep ${n + 1}\n`, { mode: 0o755 });
    const slow = await gitSession({ env: { ...GENV, PATH: `${fake}:${process.env.PATH}` } });
    try {
      await slow.run(`cd '${repo}'`);
      const t0 = Date.now();
      const pending = slow.gitNow();
      await sleep(200);
      const h0 = Date.now();
      assert.equal((await fetch(`http://127.0.0.1:${slow.a.port}/health`, { headers: { authorization: 'Bearer smoke2' }, signal: AbortSignal.timeout(1500) })).status, 200);
      assert.ok(Date.now() - h0 < 500, 'the service answers other requests while git is stuck');
      const g = await pending;
      const ms = Date.now() - t0;
      assert.equal(g.repo, false);
      assert.ok(ms >= 900 && ms < 1700, `${ms} ms`);
      await until('the stuck git and what it started are gone', async () => !psTable().some((p) => p.cmd.includes(`sleep ${n}`) || p.cmd.includes(`sleep ${n + 1}`)), 5000);
      // asking again right away costs nothing (the failure is kept 2 s too)
      const t1 = Date.now();
      assert.equal((await slow.gitNow()).repo, false);
      assert.ok(Date.now() - t1 < 300, 'cached');
      await stopClean(slow.a.proc);
    } finally { try { slow.a.proc.kill('SIGKILL'); } catch { /* gone */ } }
    assert.ok(!psTable().some((p) => p.cmd.includes(`sleep ${n}`)), 'no stuck git left after the service stopped');
  });

  // ---- a folder whose NAME would break the marker (line break, CR, ESC, CAN, ';', '%') --------------------------------------
  // The hook writes the folder in `OSC 133;D;<exit>;<cwd>`; raw, such a name made the parser abandon the OSC and the block stayed running.
  await step('folders with \\n, CR, ESC, CAN, ";" and "%" in the name: the block closes, the folder is exact (cd, /git, /complete), a prompt printed after D is ignored, and the shell restarts there', async () => {
    const ansiC = (s) => `$'${s.replace(/[\\']/g, '\\$&').replace(/[\u0000-\u001f\u007f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`)}'`;
    const home = mkdtempSync(join(tmpdir(), 'termblocks-smoke-cwdhome-'));
    const base = mkdtempSync(join(tmpdir(), 'termblocks-smoke-cwd-'));
    const names = ['nl\ndir', 'esc\x1bdir', 'cr\rdir', 'can\x18dir', 'semi;pct%41', 'esc-st\x1b\\dir', 'tab\tdir é 日本'];
    const dirs = names.map((n) => { const d = join(base, n); mkdirSync(d); return d; });
    const repo = dirs[0];
    G(repo, 'init', '-q'); writeFileSync(join(repo, 'zzmarker.txt'), 'x'); G(repo, 'add', '.'); G(repo, 'commit', '-qm', 'c'); writeFileSync(join(repo, 'new.txt'), 'n');
    const dataDir = mkdtempSync(join(tmpdir(), 'termblocks-smoke-cwddata-'));
    const a = await spawnSvc({ dir: dataDir, home, env: { ...GENV } });
    let b = null;
    try {
      assert.equal((await a.call('POST', '/attach', { cwd: base, cols: 90, rows: 24, shell })).status, 200);
      await until('shell ready', async () => (await a.call('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 60000);
      const sid = (await a.call('GET', '/sessions')).json.initial;
      const run = async (cmd) => { const r = await a.call('POST', '/run', { cmd, sessionId: sid }); assert.equal(r.status, 200, JSON.stringify(r.json)); return until(`block ${r.json.id} (${JSON.stringify(cmd)}) to close`, async () => { const o = (await a.call('GET', `/out?id=${r.json.id}&from=0&sessionId=${sid}`)).json; return o.state === 'done' ? o : null; }, 30000); };
      const cwdNow = async () => (await a.call('GET', `/state?outs=0&sessionId=${sid}`)).json.cwd;
      // a theme that prints a prompt after our D (p10k does): it must not appear in any block
      await run(shell === 'zsh' ? "__pp() { print -n 'P10K-PROMPT> ' }; precmd_functions+=(__pp)" : "PROMPT_COMMAND=\"${PROMPT_COMMAND%; __oc_arm}; printf 'P10K-PROMPT> '; __oc_arm\"");
      for (const [i, d] of dirs.entries()) {
        const o = await run(`cd ${ansiC(d)}`);
        assert.equal(o.exit, 0, `cd into ${JSON.stringify(names[i])}`);
        assert.equal(norm(await cwdNow()), norm(d), `the folder is exact for ${JSON.stringify(names[i])}`);
        const p = await run('pwd');
        assert.equal(p.exit, 0);
        assert.equal(norm(p.cwd), norm(d), `the block's own folder for ${JSON.stringify(names[i])}`);
        assert.equal(norm(p.data.replace(/\r\n/g, '\n').replace(/\n$/, '')), norm(d), 'and pwd agrees (the tty turns each \\n of the name into \\r\\n)');
        assert.ok(!p.data.includes('P10K-PROMPT'), 'the prompt printed after D is not in the block');
        assert.equal(p.data.includes('\x1b]'), false);
      }
      // the same folder is where /git and /complete look
      await run(`cd ${ansiC(repo)}`);
      const g = (await a.call('GET', `/git?sessionId=${sid}`)).json;
      assert.deepEqual([g.repo, g.branch !== undefined, g.untracked], [true, true, 1], JSON.stringify(g));
      const c = (await a.call('POST', '/complete', { sessionId: sid, line: 'ls zzm', cursor: 6 })).json;
      assert.deepEqual(c.items.map((x) => x.text), ['zzmarker.txt'], JSON.stringify(c));
      // and a normal folder after all that still works
      await run(`cd '${base}'`);
      assert.equal(norm(await cwdNow()), norm(base));
      // the shell comes back in the last folder after a restart of the service
      await run(`cd ${ansiC(dirs[1])}`);
      await until('state saved with that folder', async () => { try { return readdirSync(stateDir(dataDir)).some((f) => f.startsWith('session-') && readFileSync(join(stateDir(dataDir), f), 'utf8').includes(JSON.stringify(dirs[1]).slice(1, -1).replace(/\\\\/g, '\\\\'))); } catch { return false; } }, 8000);
      await stopClean(a.proc);
      b = await spawnSvc({ dir: dataDir, home, env: { ...GENV } });
      assert.equal((await b.call('POST', '/attach', { cwd: base, cols: 90, rows: 24, shell })).status, 200);
      await until('restored shell ready', async () => (await b.call('GET', '/sessions')).json.sessions.every((x) => x.state === 'ready'), 60000);
      const restored = (await b.call('GET', '/sessions')).json.sessions[0];
      assert.equal(norm(restored.cwd), norm(dirs[1]), 'the saved folder is exact');
      const r = await runIn(b.call)(restored.sessionId, 'pwd');
      assert.equal(norm(r.data.replace(/\r\n/g, '\n').replace(/\n$/, '')), norm(dirs[1]), 'the new shell really is in that folder');
      await stopClean(b.proc);
    } finally { for (const x of [a, b]) if (x) { try { x.proc.kill('SIGKILL'); } catch { /* gone */ } } }
  });
} catch (e) {
  failed++; console.log(`  FAIL setup: ${e.message}`);
  try { console.log(JSON.stringify((await call('GET', '/state?outs=0')).json.diag, null, 1)); } catch { /* service down */ }
} finally {
  svc.kill('SIGTERM');
  await sleep(2000);
  await step('after the service stops, no relay or shell is left behind', async () => {
    const left = [...relayPids].filter((pid) => alive(pid));
    assert.deepEqual(left, [], `relays still alive: ${left}`);
    assert.ok(!psTable().some((p) => /sleep (4242|4343)/.test(p.cmd)), 'a test sleep is still running');
  });
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
