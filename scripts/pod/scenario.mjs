// Runs INSIDE the simulated container (scripts/pod/run.sh starts it): the service as a locked-down container would run it, then a tour of what must work. Report lines start with "RESULT".
// env: MODE=strict  everything read-only except the data dir (/data); HOME is a read-only folder; /tmp is read-only too
//      MODE=writes  /tmp and HOME are writable tmpfs: afterwards it lists what the service left there
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MODE = process.env.MODE || 'strict';
const EXT = '/ext';
const DATA = '/data';
const HOME = process.env.HOME;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = (ok, what, extra = '') => { console.log(`RESULT ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` — ${extra}` : ''}`); if (!ok) process.exitCode = 1; };
const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await sleep(100); } return null; };

const port = 42000 + (process.pid % 2000);
const call = async (m, p, b) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: m, headers: { authorization: 'Bearer pod', 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, json: await r.json() }; };
let svc = null;
let svcErr = '';
const start = async () => {
  svc = spawn(process.execPath, [join(EXT, 'service/main.js')], { env: { PATH: process.env.PATH, HOME, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: 'pod', OPENCHAMBER_SERVICE_DATA_DIR: DATA, LANG: 'C.UTF-8' }, stdio: ['ignore', 'pipe', 'pipe'] });
  svc.stderr.on('data', (d) => { svcErr += d; });
  svc.stdout.on('data', (d) => { svcErr += d; });
  return !!(await until(async () => (await call('GET', '/health').catch(() => null))?.status === 200, 10000));
};
const stop = async (sig = 'SIGTERM') => { const done = new Promise((r) => svc.once('exit', r)); svc.kill(sig); await Promise.race([done, sleep(6000)]); };
const state = async () => (await call('GET', '/state?outs=0')).json;
const run = async (cmd) => { const r = await call('POST', '/run', { cmd }); if (r.status !== 200) return { exit: -1, data: JSON.stringify(r.json) }; return until(async () => { const o = (await call('GET', `/out?id=${r.json.id}&from=0`)).json; return o.state === 'done' ? o : null; }); };

const ls = (d) => { try { return readdirSync(d); } catch { return null; } };
const mode = (p) => (statSync(p).mode & 0o777).toString(8);
const snapshotTree = (roots) => { const out = new Map(); const walk = (d, depth = 0) => { for (const n of ls(d) ?? []) { const p = join(d, n); try { const st = statSync(p); out.set(p, st.mtimeMs + ':' + st.size); if (st.isDirectory() && depth < 6) walk(p, depth + 1); } catch { /* gone */ } } }; for (const r of roots) walk(r); return out; };

console.log(`MODE=${MODE} uid=${process.getuid()} HOME=${HOME} node=${process.version}`);
const before = snapshotTree(['/tmp', HOME, '/home', '/var/tmp', '/dev/shm']);

res(await start(), 'the service starts as uid 10001 with a read-only rootfs');
res((await call('POST', '/attach', { cwd: EXT, cols: 100, rows: 30 })).status === 200, 'attach (no shell asked for: the default)');
res(!!(await until(async () => (await state()).state === 'ready', 30000)), 'shell ready');
const st0 = await call('GET', '/sessions');
const sess = st0.json.sessions[0];
res(sess.shell === 'bash' && JSON.stringify(sess.shells) === '["bash"]', 'default shell is bash, only bash is offered', `${sess.shell} ${JSON.stringify(sess.shells)} python=${sess.diag.python}`);
const asked = await call('POST', '/sessions', { cwd: EXT, shell: 'zsh' });
await until(async () => (await call('GET', `/state?outs=0&sessionId=${asked.json.sessionId}`)).json.state === 'ready', 30000);
res((await call('GET', `/state?outs=0&sessionId=${asked.json.sessionId}`)).json.shell === 'bash', 'a tab that asks for zsh gets bash');

const e = await run('echo hello-pod; id -u; echo "HOME=$HOME"; pwd');
res(e.exit === 0 && /hello-pod/.test(e.data) && /10001/.test(e.data), 'a command runs', e.data.replace(/\r?\n/g, ' | ').slice(0, 100));
const w = await run('touch /ext/x 2>&1; touch /usr/x 2>&1; touch "$HOME/x" 2>&1; echo done');
res(/Read-only file system|Permission denied/.test(w.data), 'the shell itself cannot write outside (the sandbox is real)', w.data.replace(/\r?\n/g, ' | ').slice(0, 150));
const g = await run('cd /ext && git status --short | head -3; echo git=$?');
res(g.exit === 0, 'git status in a read-only checkout (the extension folder)', g.data.replace(/\r?\n/g, ' | ').slice(0, 120));
const gi = await call('GET', '/git');
res(gi.status === 200 && gi.json.repo === false, '/git in /ext (owned by another uid: git refuses it as "dubious ownership"): the line just does not appear', JSON.stringify(gi.json).slice(0, 60));
const mk = await run('mkdir -p /data/proj && cd /data/proj && git init -q -b main && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m first && echo made');
const gi2 = await run('cd /data/proj'); const gj = await call('GET', '/git');
res(mk.exit === 0 && gj.json.repo === true && gj.json.branch === 'main', '/git in a repository the pod user owns (under /data)', JSON.stringify(gj.json).slice(0, 70));
await run('cd /ext');
const big = await run('yes line | head -n 100000');
res(big.exit === 0 && big.truncated !== undefined, 'big output finishes');
const comp = await call('POST', '/complete', { line: 'gi', cursor: 2 });
res(comp.status === 200 && comp.json.items.some((i) => i.text === 'git'), 'Tab completion lists git from the shell\'s PATH');
const hf = await call('GET', '/histfile');
res(hf.status === 200 && hf.json.available === false, '/histfile with no history file: an inert answer', hf.json.reason);

// saved commands in the data dir
const sv = await call('POST', '/saved', { name: 'pod', command: 'echo {{x=1}}' });
res(sv.status === 200 && sv.json.persisted === true && sv.json.persistent === true, 'saved commands are written to the data dir', JSON.stringify({ persisted: sv.json.persisted }));

// full screen: the test program (node), no vim/less in the image
const alt = await call('POST', '/run', { cmd: `node ${EXT}/test/fixtures/altprog.mjs` });
const gotAlt = await until(async () => (await state()).blocks.find((b) => b.id === alt.json.id)?.alt === true);
res(!!gotAlt, 'a full-screen program enters the alternate screen');
await call('POST', '/resize', { cols: 70, rows: 20, alt: true });
await call('POST', '/input', { data: 'a' });
const raw = await until(async () => { const r = (await call('GET', `/raw?id=${alt.json.id}&from=0`)).json; return /ALT-SCREEN 70x20/.test(r.data) && /KEYS: 61/.test(r.data) ? r : null; });
res(!!raw, 'keys and resize reach it (pty resize + SIGWINCH on Linux)');
await call('POST', '/input', { data: 'q' });
const done = await until(async () => { const o = (await call('GET', `/out?id=${alt.json.id}&from=0`)).json; return o.state === 'done' ? o : null; });
res(done && /BEFORE-ALT/.test(done.data) && /AFTER-ALT/.test(done.data) && done.alt === false, 'it leaves cleanly: before/after output kept');
// killed in raw mode: Ctrl-C must still work afterwards
const die = await call('POST', '/run', { cmd: `node ${EXT}/test/fixtures/altprog.mjs --die` });
await until(async () => (await state()).blocks.find((b) => b.id === die.json.id)?.alt === true);
await call('POST', '/input', { data: 'd' });
await until(async () => (await state()).blocks.find((b) => b.id === die.json.id)?.state === 'done');
const sl = await call('POST', '/run', { cmd: 'sleep 30' });
await until(async () => (await state()).blocks.find((b) => b.id === sl.json.id)?.state === 'running'); await sleep(500);
await call('POST', '/input', { data: '\x03' });
const sld = await until(async () => { const o = (await call('GET', `/out?id=${sl.json.id}&from=0`)).json; return o.state === 'done' ? o : null; }, 8000);
res(!!sld && sld.exit !== 0, 'after a kill -9 inside raw mode Ctrl-C still interrupts the next command');

// persistence, kill -9 and restart
const blocksBefore = (await state()).blocks.length;
await run('sleep 600 &'); await call('POST', '/run', { cmd: 'sleep 500' }); await sleep(800);
await stop('SIGKILL'); await sleep(800);
res(await start(), 'restart after kill -9');
await call('POST', '/attach', { cwd: EXT, cols: 100, rows: 30 });
await until(async () => (await state()).state === 'ready', 30000);
const after = await state();
res(after.blocks.length >= blocksBefore && after.blocks.some((b) => b.interrupted), 'blocks are restored from the data dir, the one that was running is "interrupted"', `${after.blocks.length} blocks, restore=${JSON.stringify((await call('GET', '/sessions')).json.restore)}`);
res((await call('GET', '/saved')).json.commands.length === 1, 'saved commands survived');
res((await run('echo alive-again')).exit === 0, 'and the shell works again');
await stop('SIGTERM');
await sleep(1500);
const left = execFileSync('sh', ['-c', 'ps -eo pid,args | grep -E "ptyrelay|sleep [0-9]|altprog|bash --noediting" | grep -v grep || true'], { encoding: 'utf8' }).trim();
res(left === '', 'after a clean stop no relay, shell or job is left', left.replace(/\n/g, ' | '));

// what is on the data dir
const names = ls(DATA) ?? [];
res(names.includes('termblocks-state') && names.includes('saved-commands'), 'the data dir holds termblocks-state and saved-commands', names.join(', '));
const perms = [DATA, join(DATA, 'termblocks-state'), join(DATA, 'saved-commands')].map((p) => `${p}:${mode(p)}`);
const files = (ls(join(DATA, 'termblocks-state')) ?? []).map((n) => mode(join(DATA, 'termblocks-state', n)));
res(perms.slice(1).every((x) => x.endsWith(':700')) && files.every((m) => m === '600'), 'folders are 0700 and files 0600', perms.join(' ') + ' files=' + [...new Set(files)].join(','));

// nothing outside /data
const afterTree = snapshotTree(['/tmp', HOME, '/home', '/var/tmp', '/dev/shm']);
const created = [...afterTree.keys()].filter((k) => !before.has(k));
const changed = [...afterTree.keys()].filter((k) => before.has(k) && before.get(k) !== afterTree.get(k));
if (MODE === 'strict') res(created.length === 0 && changed.length === 0, 'nothing was created or changed outside /data (everything else is read-only and the service did not complain)', `${created.length} created`);
else console.log(`RESULT info  outside /data in MODE=writes: created ${JSON.stringify(created)} changed ${JSON.stringify(changed)}`);
const errs = svcErr.split('\n').filter((l) => /EROFS|EACCES|EPERM|read-only|Permission denied|ENOENT|Error/i.test(l));
res(errs.length === 0, 'the service wrote no error about a file it could not write', errs.slice(0, 3).join(' | '));
