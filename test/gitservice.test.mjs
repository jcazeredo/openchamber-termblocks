import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { planFilters } from '../src/core/gitstatus.ts';
import { createGitService, GIT_ARGS, gitEnv, gitRunner } from '../src/service/gitstatus.ts';

const tmp = (p = 'termblocks-git-test-') => mkdtempSync(join(tmpdir(), p));
const ok = (out) => ({ code: 0, out, truncated: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- cache, sharing, one git at a time ---------------------------------------------------------------------------------------

test('git service: two asks in a row run git once; after 2 s (and after invalidate) again', async () => {
  let runs = 0;
  let clock = 1000;
  const g = createGitService({ run: async () => { runs++; return ok('## main\n M a\n'); }, now: () => clock });
  const a = await g.get('s1', '/x');
  const b = await g.get('s1', '/x');
  assert.deepEqual([runs, a.repo, a.modified, b === a], [1, true, 1, true]);
  clock += 1999;
  await g.get('s1', '/x');
  assert.equal(runs, 1, 'still inside the 2 s');
  clock += 2;
  await g.get('s1', '/x');
  assert.equal(runs, 2, 'after 2 s');
  g.invalidate('/x');
  await g.get('s1', '/x');
  assert.equal(runs, 3, 'a finished command invalidates it');
  await g.get('s2', '/other');
  assert.equal(runs, 4, 'another folder is another entry');
  await g.get('s2', '/x');
  assert.equal(runs, 4, 'the cache is per folder, not per session');
});

test('git service: concurrent asks for the same folder share one git; one at a time per session; sessions do not wait for each other', async () => {
  let live = 0;
  let peak = 0;
  let runs = 0;
  const per = new Map();
  const run = async (cwd) => {
    runs++; live++; peak = Math.max(peak, live);
    per.set(cwd, (per.get(cwd) ?? 0) + 1);
    await sleep(60);
    live--;
    return ok('## main\n');
  };
  const g = createGitService({ run });
  const same = await Promise.all([g.get('s1', '/a'), g.get('s1', '/a'), g.get('s2', '/a'), g.get('s3', '/a')]);
  assert.deepEqual([runs, same.every((x) => x.repo)], [1, true]);
  // one session asking about three folders: they queue
  runs = 0; peak = 0;
  await Promise.all([g.get('s9', '/b1'), g.get('s9', '/b2'), g.get('s9', '/b3')]);
  assert.deepEqual([runs, peak], [3, 1], 'never two git at once for one session');
  // three sessions, three folders: together
  runs = 0; peak = 0;
  await Promise.all([g.get('t1', '/c1'), g.get('t2', '/c2'), g.get('t3', '/c3')]);
  assert.deepEqual([runs, peak], [3, 3]);
});

test('git service: every failure is { repo: false }, is kept 2 s too, and never rejects', async () => {
  const cases = [
    { code: 128, out: 'fatal: not a git repository\n', truncated: false },
    { code: null, out: '', truncated: false },
    { code: null, out: '', truncated: false, timedOut: true },
    { code: 0, out: '', truncated: false },
    { code: 0, out: 'garbage\n', truncated: false },
    { code: 1, out: '## main\n M a\n', truncated: false },
  ];
  for (const c of cases) {
    let runs = 0;
    const g = createGitService({ run: async () => { runs++; return c; } });
    assert.deepEqual(await g.get('s', '/x'), { repo: false }, JSON.stringify(c));
    await g.get('s', '/x');
    assert.equal(runs, 1);
  }
  const g = createGitService({ run: async () => { throw new Error('boom'); } });
  assert.deepEqual(await g.get('s', '/x'), { repo: false });
  const t = createGitService({ run: async () => ({ code: 0, out: '## main\n M a\n', truncated: true }) });
  assert.equal((await t.get('s', '/x')).truncated, true);
});

test('git service: an answer that was already running when something changed is not kept', async () => {
  let runs = 0;
  const g = createGitService({ run: async () => { runs++; await sleep(40); return ok('## main\n'); } });
  const p = g.get('s', '/x');
  await sleep(10); // git is running now
  g.invalidate('/x');
  await p;
  await g.get('s', '/x');
  assert.equal(runs, 2);
});

// ---- the runner: a fake git, to see what is started and how it is stopped ----------------------------------------------------

const fakeGit = (body) => {
  const dir = tmp('termblocks-fakegit-');
  const bin = join(dir, 'git');
  writeFileSync(bin, `#!/bin/sh\n${body}\n`);
  chmodSync(bin, 0o755);
  return { dir, bin };
};
const psHas = (needle) => execFileSync('ps', ['-axo', 'command=']).toString().includes(needle);
/** true when `needle` is gone from the process table, waiting up to 3 s (the kill is immediate; a loaded machine may take a moment to show it) */
const gone = async (needle) => { for (let i = 0; i < 30; i++) { if (!psHas(needle)) return true; await sleep(100); } return false; };

test('runner: a git that never answers is killed with its whole process group at 1 s: { timedOut }, nothing left behind', async () => {
  // (the durations are made up at run time, so no command line that merely mentions them can be mistaken for a leftover process)
  const n1 = 20_000 + (process.pid % 5000);
  const n2 = n1 + 7;
  const { dir } = fakeGit(`sleep ${n1} &\nsleep ${n2}\n`);
  const run = gitRunner({ env: { PATH: `${dir}:/usr/bin:/bin` } });
  const t0 = Date.now();
  const r = await run(tmpdir());
  const ms = Date.now() - t0;
  assert.equal(r.timedOut, true);
  assert.ok(ms >= 900 && ms < 1600, `${ms} ms`);
  assert.ok(await gone(`sleep ${n1}`) && await gone(`sleep ${n2}`), 'the git and the processes it started are gone');
  const g = createGitService({ run });
  const t1 = Date.now();
  assert.deepEqual(await g.get('s', tmpdir()), { repo: false });
  assert.ok(Date.now() - t1 < 1600);
  assert.ok(await gone(`sleep ${n1}`) && await gone(`sleep ${n2}`));
});

test('runner: git not in PATH, a folder that does not exist, a git that crashes: all quiet', async () => {
  const empty = tmp();
  assert.deepEqual(await gitRunner({ env: { PATH: empty } })(tmpdir()), { code: null, out: '', truncated: false });
  const { dir } = fakeGit('echo "## main"; exit 0');
  const r = await gitRunner({ env: { PATH: dir } })(join(tmpdir(), 'no-such-folder-xyz'));
  assert.equal(r.code, null);
  const crash = fakeGit('kill -9 $$');
  const c = await gitRunner({ env: { PATH: crash.dir } })(tmpdir());
  assert.notEqual(c.code, 0);
  const g = createGitService({ run: gitRunner({ env: { PATH: crash.dir } }) });
  assert.deepEqual(await g.get('s', tmpdir()), { repo: false });
});

test('runner: the arguments, a clean environment, stdin closed', async () => {
  const { dir } = fakeGit('echo "ARGS: $*"; env | grep "^GIT_" | sort; echo "LC_ALL=$LC_ALL"; read line; echo "stdin-eof:$?"');
  const base = { PATH: `${dir}:/usr/bin:/bin`, HOME: tmp(), GIT_DIR: '/nonexistent/.git', GIT_WORK_TREE: '/nonexistent', GIT_INDEX_FILE: '/nonexistent/idx', GIT_COMMON_DIR: '/x', GIT_PREFIX: 'p/', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const r = await gitRunner({ env: base })(tmpdir());
  assert.equal(r.code, 0);
  assert.match(r.out, /^ARGS: --no-optional-locks -c core\.fsmonitor=false -c gc\.auto=0 status --porcelain=v1 -b$/m);
  assert.deepEqual(GIT_ARGS, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', 'status', '--porcelain=v1', '-b']);
  for (const gone of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX']) assert.ok(!new RegExp(`^${gone}=`, 'm').test(r.out), `${gone} leaked into git`);
  for (const kept of ['GIT_OPTIONAL_LOCKS=0', 'GIT_TERMINAL_PROMPT=0', 'GIT_CONFIG_GLOBAL=/dev/null', 'GIT_CONFIG_NOSYSTEM=1', 'LC_ALL=C']) assert.ok(r.out.includes(kept), kept);
  assert.match(r.out, /stdin-eof:[1-9]/, 'stdin is closed: read gets end-of-file at once');
  assert.deepEqual(Object.keys(gitEnv({ GIT_DIR: 'x', A: '1' })).sort(), ['A', 'GIT_OPTIONAL_LOCKS', 'GIT_PAGER', 'GIT_TERMINAL_PROMPT', 'LC_ALL']);
});

test('runner: output is read up to 1 MB, the rest thrown away; the counts say "or more"', async () => {
  const { dir } = fakeGit('case "$2" in config) exit 1;; esac; echo "## main"; i=0; yes "?? some/long/path/to/a/new/file/name.txt" | head -c 4000000');
  const r = await gitRunner({ env: { PATH: `${dir}:/usr/bin:/bin` } })(tmpdir());
  assert.equal(r.code, 0);
  assert.equal(r.truncated, true);
  assert.ok(r.out.length <= 1024 * 1024 && r.out.endsWith('\n'), `${r.out.length}`);
  const g = createGitService({ run: gitRunner({ env: { PATH: `${dir}:/usr/bin:/bin` } }) });
  const a = await g.get('s', tmpdir());
  assert.equal(a.repo, true);
  assert.equal(a.truncated, true);
  assert.ok(a.untracked > 20_000, `${a.untracked}`);
});

// ---- real git in temporary repositories --------------------------------------------------------------------------------------

const hasGit = (() => { try { execFileSync('git', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const GENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...args) => execFileSync('git', ['-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...args], { cwd, env: GENV, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const svc = () => createGitService({ run: gitRunner({ env: GENV }), ttlMs: 0 });

test('real git: clean, modified, new, conflicts-free counts; a subfolder; outside a repository', { skip: !hasGit }, async () => {
  const dir = tmp();
  git(dir, 'init', '-q');
  const g = svc();
  const empty = await g.get('s', dir);
  assert.deepEqual([empty.repo, empty.branch, empty.unborn], [true, 'main', true], 'a repository with no commit yet');
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  writeFileSync(join(dir, 'b.txt'), 'b\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'one');
  const clean = await g.get('s', dir);
  assert.deepEqual([clean.branch, clean.modified, clean.untracked, clean.ahead, clean.behind, clean.upstream, clean.unborn], ['main', 0, 0, 0, 0, null, false]);
  writeFileSync(join(dir, 'a.txt'), 'changed\n');
  writeFileSync(join(dir, 'new one.txt'), 'x\n');
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'sub', 'n2.txt'), 'x\n');
  git(dir, 'add', 'b.txt');
  writeFileSync(join(dir, 'b.txt'), 'b2\n'); // staged and then changed again: still one file
  const dirty = await g.get('s', dir);
  assert.deepEqual([dirty.modified, dirty.untracked], [2, 2]);
  const inSub = await g.get('s', join(dir, 'sub'));
  assert.deepEqual([inSub.repo, inSub.modified, inSub.untracked], [true, 2, 2], 'from a subfolder, the whole repository');
  const outside = await g.get('s', tmp('termblocks-norepo-'));
  assert.deepEqual(outside, { repo: false });
});

test('real git: upstream, ahead and behind, detached, gone', { skip: !hasGit }, async () => {
  const root = tmp();
  const bare = join(root, 'remote.git');
  const w1 = join(root, 'w1');
  const w2 = join(root, 'w2');
  git(root, 'init', '-q', '--bare', bare);
  git(root, 'clone', '-q', bare, w1);
  writeFileSync(join(w1, 'f.txt'), '1\n');
  git(w1, 'add', '.'); git(w1, 'commit', '-qm', 'c1'); git(w1, 'push', '-q', '-u', 'origin', 'main');
  const g = svc();
  const synced = await g.get('s', w1);
  assert.deepEqual([synced.branch, synced.upstream, synced.ahead, synced.behind], ['main', 'origin/main', 0, 0]);
  writeFileSync(join(w1, 'f.txt'), '2\n'); git(w1, 'commit', '-qam', 'c2');
  writeFileSync(join(w1, 'f.txt'), '3\n'); git(w1, 'commit', '-qam', 'c3');
  assert.deepEqual([(await g.get('s', w1)).ahead, (await g.get('s', w1)).behind], [2, 0]);
  git(w1, 'push', '-q');
  git(root, 'clone', '-q', bare, w2);
  writeFileSync(join(w2, 'f.txt'), '4\n'); git(w2, 'commit', '-qam', 'c4'); git(w2, 'push', '-q');
  git(w1, 'fetch', '-q');
  writeFileSync(join(w1, 'f.txt'), '5\n'); git(w1, 'commit', '-qam', 'c5');
  const both = await g.get('s', w1);
  assert.deepEqual([both.ahead, both.behind], [1, 1]);
  git(w1, 'checkout', '-q', '--detach', 'HEAD');
  const det = await g.get('s', w1);
  assert.deepEqual([det.detached, det.branch, det.upstream], [true, null, null]);
  git(w1, 'checkout', '-q', 'main');
  git(w2, 'push', '-q', 'origin', 'main:topic');
  git(w1, 'fetch', '-q');
  git(w1, 'checkout', '-q', '-b', 'topic', '--track', 'origin/topic'); git(w1, 'push', '-q', 'origin', '--delete', 'topic'); git(w1, 'fetch', '-q', '--prune');
  const gone = await g.get('s', w1);
  assert.deepEqual([gone.branch, gone.gone], ['topic', true]);
});

test('real git: a merge conflict is counted apart; a stale index.lock does not stop it; GIT_DIR in the service environment does not redirect it', { skip: !hasGit }, async () => {
  const dir = tmp();
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'f.txt'), 'base\n'); git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'base');
  git(dir, 'checkout', '-q', '-b', 'other'); writeFileSync(join(dir, 'f.txt'), 'other\n'); git(dir, 'commit', '-qam', 'o');
  git(dir, 'checkout', '-q', 'main'); writeFileSync(join(dir, 'f.txt'), 'main\n'); git(dir, 'commit', '-qam', 'm');
  try { git(dir, 'merge', 'other'); } catch { /* conflict, as intended */ }
  writeFileSync(join(dir, 'g.txt'), 'x\n');
  writeFileSync(join(dir, '.git', 'index.lock'), '');
  const before = statSync(join(dir, '.git', 'index.lock')).mtimeMs;
  const hostile = createGitService({ run: gitRunner({ env: { ...GENV, GIT_DIR: '/nonexistent/.git', GIT_WORK_TREE: '/nonexistent' } }), ttlMs: 0 });
  const a = await hostile.get('s', dir);
  assert.deepEqual([a.repo, a.conflicts, a.modified, a.untracked], [true, 1, 0, 1]);
  assert.ok(existsSync(join(dir, '.git', 'index.lock')) && statSync(join(dir, '.git', 'index.lock')).mtimeMs === before, 'the lock was neither taken nor removed');
});

test('real git: a branch name that looks like HTML is just text', { skip: !hasGit }, async () => {
  const dir = tmp();
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'f'), '1'); git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'c');
  git(dir, 'checkout', '-q', '-b', '<img/src=x/onerror=alert(1)>');
  const a = await svc().get('s', dir);
  assert.equal(a.branch, '<img/src=x/onerror=alert(1)>');
});

// ---- filter drivers: a repository's own .git/config + .gitattributes must not make the status run a command --------------------------

const cfgZ = (...pairs) => pairs.map(([k, v]) => (v === undefined ? k : `${k}\n${v}`)).join('\0') + '\0';
const envPairs = (plan) => { const o = []; for (let i = 0; i < Number(plan.env.GIT_CONFIG_COUNT ?? 0); i++) o.push([plan.env[`GIT_CONFIG_KEY_${i}`], plan.env[`GIT_CONFIG_VALUE_${i}`]]); return o; };

test('planFilters: every driver is switched off (clean, process empty; required false) except git-lfs with exactly its own commands', () => {
  assert.deepEqual(planFilters(''), { env: {}, neutralised: [], kept: [] });
  const p = planFilters(cfgZ(['filter.evil.clean', "sh -c 'touch /x; cat'"], ['filter.evil.smudge', 'cat'], ['filter.evil.required', 'true']));
  assert.deepEqual(p.neutralised, ['evil']);
  assert.deepEqual(envPairs(p), [['filter.evil.clean', ''], ['filter.evil.process', ''], ['filter.evil.required', 'false']]);
  assert.equal(p.env.GIT_CONFIG_COUNT, '3');
  const lfs = planFilters(cfgZ(['filter.lfs.clean', 'git-lfs clean -- %f'], ['filter.lfs.smudge', 'git-lfs smudge -- %f'], ['filter.lfs.process', 'git-lfs filter-process'], ['filter.lfs.required', 'true']));
  assert.deepEqual([lfs.kept, lfs.neutralised, lfs.env], [['lfs'], [], {}]);
  assert.deepEqual(planFilters(cfgZ(['filter.lfs.process', 'git-lfs filter-process'])).kept, ['lfs'], 'only some of its variables set');
  // the name "lfs" with another command is a trap, not git-lfs
  for (const bad of [['filter.lfs.clean', 'sh -c evil'], ['filter.lfs.process', 'git-lfs filter-process --evil'], ['filter.lfs.smudge', 'git-lfs smudge -- %f; touch /x']]) {
    assert.deepEqual(planFilters(cfgZ(bad)).neutralised, ['lfs'], JSON.stringify(bad));
  }
  assert.deepEqual(planFilters(cfgZ(['filter.lfs.clean', 'git-lfs clean -- %f'], ['filter.lfs.clean', 'evil'])).neutralised, ['lfs'], 'a later line wins, as in git');
  // odd names: dots, spaces, equals signs, upper case in the name (the section and variable are lower case in git, the name is not)
  const odd = planFilters(cfgZ(['filter.a.b.c.clean', 'x'], ['filter.sp ace.clean', 'x'], ['filter.k=v.clean', 'x'], ['filter.MiXed.CLEAN', 'x'], ['filter.nocmd']));
  assert.deepEqual(odd.neutralised, ['a.b.c', 'sp ace', 'k=v', 'MiXed', 'nocmd'].filter((n) => n !== 'nocmd'), 'a bare key with no variable is not a driver');
  assert.ok(envPairs(odd).some(([k]) => k === 'filter.k=v.clean'), 'any name goes through (environment, not -c)');
  // junk and limits
  assert.deepEqual(planFilters('garbage\0\0filter.\0filter..clean\nx\0'), { env: {}, neutralised: [], kept: [] });
  const many = planFilters(cfgZ(...Array.from({ length: 41 }, (_, i) => [`filter.d${i}.clean`, 'x'])));
  assert.equal(many, null, 'more than 40 drivers: no git at all');
  assert.equal(planFilters(cfgZ(...Array.from({ length: 40 }, (_, i) => [`filter.d${i}.clean`, 'x']))).env.GIT_CONFIG_COUNT, '120');
});

test('real git: a hostile filter.clean in .git/config + .gitattributes is NOT run by the status (the same repo run by a plain git status DOES run it)', { skip: !hasGit }, async () => {
  const dir = tmp();
  const marker = (n) => join(dir, '..', `${n}-${process.pid}.marker`);
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'f.txt'), 'data\n'); writeFileSync(join(dir, '.gitattributes'), '* text\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'c');
  const arm = (name, extra = []) => { // a filter that leaves a file behind when it runs, selected by an attribute, and a stat-dirty file
    git(dir, 'config', 'filter.evil.clean', `sh -c 'touch ${marker(name)}; cat'`);
    for (const [k, v] of extra) git(dir, 'config', k, v);
    writeFileSync(join(dir, '.gitattributes'), '* text\nf.txt filter=evil\n');
    const t = new Date(Date.now() + 5000); utimesSync(join(dir, 'f.txt'), t, t);
  };
  // control: plain git status runs it (so this test would notice if git stopped doing so, or if the trick stopped working)
  arm('plain');
  git(dir, '--no-optional-locks', 'status', '--porcelain=v1', '-b');
  assert.ok(existsSync(marker('plain')), 'control: a plain git status ran the hostile filter');
  // through the service: not run, and the answer is right
  for (const [label, extra] of [['clean only', []], ['required + process too', [['filter.evil.required', 'true'], ['filter.evil.process', `sh -c 'touch ${marker('process')}'`]]], ['a name with dots', []]]) {
    const name = label.replace(/\W/g, '');
    arm(name, extra);
    const a = await svc().get(`s-${name}`, dir);
    assert.equal(existsSync(marker(name)), false, `${label}: the filter was run by the service's status`);
    assert.equal(existsSync(marker('process')), false, `${label}: the process filter was run`);
    assert.deepEqual([a.repo, a.branch], [true, 'main'], `${label}: the line still works: ${JSON.stringify(a)}`);
  }
  // the same through a hostile GLOBAL config and from a subfolder
  const gcfg = join(tmp(), 'gitconfig');
  writeFileSync(gcfg, `[filter "evil"]\n\tclean = sh -c 'touch ${marker('global')}; cat'\n`);
  git(dir, 'config', '--unset', 'filter.evil.clean');
  git(dir, 'config', '--unset-all', 'filter.evil.required'); git(dir, 'config', '--unset-all', 'filter.evil.process');
  mkdirSync(join(dir, 'sub'), { recursive: true });
  const t = new Date(Date.now() + 9000); utimesSync(join(dir, 'f.txt'), t, t);
  const g = createGitService({ run: gitRunner({ env: { ...GENV, GIT_CONFIG_GLOBAL: gcfg } }), ttlMs: 0 });
  assert.equal((await g.get('s', join(dir, 'sub'))).repo, true);
  assert.equal(existsSync(marker('global')), false, 'a filter from the global config was run');
});
