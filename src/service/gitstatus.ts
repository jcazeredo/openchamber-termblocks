// The context line above the editor ("main  !2 ?1 ↑1"): runs `git status --porcelain=v1 -b` in the folder a session's shell is in, under a
// hard time limit, and hands the text to core/gitstatus.ts to count.
//
// What it guarantees:
//   - git is started with spawn (asynchronous, never a blocking call), no shell, stdin closed, in a process group of its own, and the
//     whole group gets SIGKILL after 1 s, so a huge repository or a stuck network mount never leaves a process behind;
//   - `GIT_OPTIONAL_LOCKS=0` and `--no-optional-locks`: asking for the status never takes the index lock, so it cannot make a git command
//     the owner is running fail; `core.fsmonitor=false` (no daemon is started) and `gc.auto=0`; no prompt (`GIT_TERMINAL_PROMPT=0`);
//   - what git prints is read up to 1 MB (the rest is thrown away, the counts are then "or more");
//   - one git at a time per session, and one per folder at a time (concurrent requests share it); the answer is kept 2 s per folder;
//   - any failure (no git in PATH, not a repository, a timeout, a crash) is just `{ repo: false }`: the line does not appear, nothing
//     is reported as an error;
//   - git may run a repository's own `filter.<name>.clean` while comparing files; before the status the service lists the filter drivers
//     (a `git config` call, which runs nothing) and switches every one off for the status except git-lfs's exact commands (see planFilters);
//   - nothing here reads a file: names in the repository are only counted by the parser, never kept.
// The folder always comes from the service (the last folder the session's shell reported), never from a request.

import { spawn, type ChildProcess } from 'node:child_process';

import { parseGitStatus, planFilters, type GitAnswer } from '../core/gitstatus.ts';

export const GIT_TIMEOUT_MS = 1000;
export const GIT_CACHE_MS = 2000;
export const GIT_MAX_BYTES = 1024 * 1024;

export type GitRun = { code: number | null; out: string; truncated: boolean; timedOut?: boolean };
export type GitRunner = (cwd: string) => Promise<GitRun>;

// Variables that would point git somewhere else than the folder we ask about.
const REPO_VARS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS'];

export const gitEnv = (base: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const k of REPO_VARS) delete env[k];
  return { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', GIT_PAGER: 'cat' };
};
export const GIT_ARGS = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', 'status', '--porcelain=v1', '-b'];

const running = new Set<ChildProcess>();
/** Kills every git this service started and is still waiting for (the service is leaving). */
export const killAllGit = () => { for (const c of running) killGroup(c); running.clear(); };
const killGroup = (c: ChildProcess) => {
  if (c.pid === undefined) return;
  try { process.kill(-c.pid, 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch { /* gone */ } }
};

const CONFIG_ARGS = ['--no-optional-locks', 'config', '-z', '--get-regexp', '^filter\\.'];
const CONFIG_MAX_BYTES = 256 * 1024;

/** One git process, asynchronous, in its own process group, killed (the whole group) after `timeoutMs`; its output read up to `maxBytes`. */
const spawnGit = (bin: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number, maxBytes: number): Promise<GitRun> => new Promise<GitRun>((resolve) => {
  let child: ChildProcess;
  try {
    child = spawn(bin, [...args], { cwd, env, stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  } catch { return resolve({ code: null, out: '', truncated: false }); }
  running.add(child);
  const chunks: Buffer[] = [];
  let size = 0;
  let truncated = false;
  let done = false;
  const finish = (r: GitRun) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    running.delete(child);
    resolve(r);
  };
  const timer = setTimeout(() => { killGroup(child); finish({ code: null, out: '', truncated: false, timedOut: true }); }, timeoutMs);
  child.stdout!.on('data', (d: Buffer) => { // keep reading after the limit so git is never held up by a full pipe; just drop the data
    if (size >= maxBytes) { truncated = true; return; }
    const room = maxBytes - size;
    chunks.push(d.length > room ? d.subarray(0, room) : d);
    size += Math.min(d.length, room);
    if (d.length > room) truncated = true;
  });
  child.on('error', () => finish({ code: null, out: '', truncated: false })); // no git in PATH, cwd gone, ...
  child.on('close', (code) => {
    let out = Buffer.concat(chunks).toString('utf8');
    if (truncated) { const nl = out.lastIndexOf('\n'); if (nl > 0) out = out.slice(0, nl + 1); } // never count half a line
    finish({ code, out, truncated });
  });
});

/**
 * The real runner: (1) ask git which filter drivers the repository defines (`git config`, runs nothing), (2) run the status with all of
 * them switched off except git-lfs's own (core/gitstatus.ts planFilters). The 1 s limit covers both. `git` is looked up in the PATH of
 * `env` (the service's own PATH unless a test says otherwise). A hostile `.git/config` or `.gitattributes` can therefore not make the
 * status run a command through a filter; what is NOT covered is listed in the README.
 */
export const gitRunner = (opts: { timeoutMs?: number; maxBytes?: number; env?: NodeJS.ProcessEnv; bin?: string } = {}): GitRunner => async (cwd) => {
  const started = Date.now();
  const timeoutMs = opts.timeoutMs ?? GIT_TIMEOUT_MS;
  const bin = opts.bin ?? 'git';
  const env = gitEnv(opts.env ?? process.env);
  const cfg = await spawnGit(bin, CONFIG_ARGS, cwd, env, timeoutMs, CONFIG_MAX_BYTES);
  if (cfg.timedOut) return cfg;
  if ((cfg.code !== 0 && cfg.code !== 1) || cfg.truncated) return { code: cfg.code ?? null, out: '', truncated: false }; // 1 = no filter at all
  const plan = planFilters(cfg.code === 0 ? cfg.out : '');
  if (!plan) return { code: null, out: '', truncated: false }; // an absurd number of drivers: no line
  const left = timeoutMs - (Date.now() - started);
  if (left < 50) return { code: null, out: '', truncated: false, timedOut: true };
  return spawnGit(bin, GIT_ARGS, cwd, { ...env, ...plan.env }, left, opts.maxBytes ?? GIT_MAX_BYTES);
};

export type GitServiceOptions = { run?: GitRunner; ttlMs?: number; now?: () => number };

export const createGitService = (opts: GitServiceOptions = {}) => {
  const run = opts.run ?? gitRunner();
  const ttl = opts.ttlMs ?? GIT_CACHE_MS;
  const now = opts.now ?? Date.now;
  const cache = new Map<string, { at: number; v: GitAnswer }>();
  const inflight = new Map<string, Promise<GitAnswer>>();
  const tails = new Map<string, Promise<unknown>>(); // per session: the last git it asked for
  let epoch = 0; // bumps on invalidate(): an answer that started before it must not be kept

  const fresh = (cwd: string): GitAnswer | null => { const h = cache.get(cwd); return h && now() - h.at < ttl ? h.v : null; };
  const answer = async (cwd: string): Promise<GitAnswer> => {
    const started = epoch;
    let r: GitRun;
    try { r = await run(cwd); } catch { r = { code: null, out: '', truncated: false }; }
    const v: GitAnswer = r.code === 0 && !r.timedOut ? parseGitStatus(r.out, r.truncated) : { repo: false };
    if (started === epoch) cache.set(cwd, { at: now(), v });
    if (cache.size > 64) for (const k of cache.keys()) { cache.delete(k); break; }
    return v;
  };

  return {
    /** The status of `cwd` for `sessionId`. Never rejects. */
    get: (sessionId: string, cwd: string): Promise<GitAnswer> => {
      const hit = fresh(cwd);
      if (hit) return Promise.resolve(hit);
      const shared = inflight.get(cwd);
      if (shared) return shared; // somebody is already asking git about this folder
      const prev = tails.get(sessionId) ?? Promise.resolve();
      const p: Promise<GitAnswer> = prev.then(() => fresh(cwd) ?? answer(cwd)); // one git at a time per session
      inflight.set(cwd, p);
      tails.set(sessionId, p);
      void p.finally(() => {
        if (inflight.get(cwd) === p) inflight.delete(cwd);
        if (tails.get(sessionId) === p) tails.delete(sessionId);
      });
      return p;
    },
    /** Something may have changed in this folder (a command just finished there): the next ask runs git again. */
    invalidate: (cwd: string) => { epoch++; cache.delete(cwd); },
    forgetSession: (sessionId: string) => { tails.delete(sessionId); },
  };
};
