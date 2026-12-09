// Termblocks service: owns several shells ("sessions", one per tab), each in its own pty. It cuts each shell's output into
// blocks (one per command) and serves them to the panel. OpenChamber starts it (keepRunning) and proxies the panel's
// requests to 127.0.0.1 with a bearer token.
//
// Every endpoint and event carries a `sessionId`. A request without one means the initial session (the one created by the
// first /attach), which keeps scripts written for the single-shell version working.
//
// Persistence: when OPENCHAMBER_SERVICE_DATA_DIR is set, the tab list and each tab's blocks are saved under
// <data dir>/termblocks-state (0700, files 0600, atomic writes, see store.ts / core/persist.ts) and restored on the next start:
// same session ids, blocks and ids continue, a block that was running comes back "interrupted", each shell starts again in
// its last folder at the first /attach. Without that variable everything stays in memory.
//   `boot`  = this run of the service (changes on every start).
//   `store` = the identity of the saved state: it stays the same across restarts while the state is restored, so ids still
//             mean the same thing. The panel keys its own saved UI state (tab names, layout, folds) on it.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { stat as statAsync } from 'node:fs/promises';
import http from 'node:http';
import { homedir, userInfo } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';

import { createServiceHost } from '@openchamber/sdk';

import { HISTFILE_TAIL_BYTES, parseHistfile } from '../core/histfile.ts';
import { META_FILE, parseMeta, parseSession, planRestore, serializeMeta, serializeSession, sessionFile, sessionIdOfFile, type StoredSession } from '../core/persist.ts';
import { readAlt, startAlt, type AltScreen } from '../core/altscreen.ts';
import { BODY_MAX as SAVED_BODY_MAX } from '../core/saved.ts';
import { capsFor, limitMessage, MAX_SESSIONS } from '../core/sessions.ts';
import { MAX_LINE, type Snapshot } from '../core/complete.ts';
import { createCompleter, decodeSnapshot } from './complete.ts';
import { createGitService, killAllGit } from './gitstatus.ts';
import { createStreamParser } from './stream.ts';
import { createSavedService } from './saved.ts';
import { readRegularFile } from './safefile.ts';
import { openStore, writeFileAtomic, type Store } from './store.ts';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const token = process.env.OPENCHAMBER_SERVICE_TOKEN ?? '';
if (!port || !token) {
  console.error('OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required');
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
// No data directory = no files at all: nothing is written outside it, and without it everything stays in memory.
const dataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR || null;
if (dataDir) { try { mkdirSync(dataDir, { recursive: true }); } catch { /* persistence below will find it unusable */ } }
// A temp file of config.json left by a process that died mid-write.
if (dataDir) { try { for (const n of readdirSync(dataDir)) if (/^\.config\.json\.\d+\.\d+\.tmp$/.test(n)) unlinkSync(join(dataDir, n)); } catch { /* nothing to clean */ } }

const INPUT_MAX = 65_536; // characters per /input (the panel sends bigger pastes in pieces)
const OUT_PAGE = 2_000_000; // chars per /out answer (the host allows 8 MB)
// Memory ceilings (200 blocks, 6 MB, 1 MB per block) are shared by the open sessions: see capsFor() in core/sessions.ts.

type BlockState = 'pending' | 'running' | 'done';
type Block = {
  id: number;
  cmd: string;
  cwd: string;
  state: BlockState;
  exit: number | null;
  startedAt: number;
  endedAt: number | null;
  out: string;
  truncated: boolean;
  fullscreen: boolean; // this program used the alternate screen at some point (kept, saved)
  alt?: boolean; // it is in the alternate screen RIGHT NOW (runtime only: never saved, never restored)
  interrupted?: boolean; // it was running when the service stopped (restored from disk): finished, exit 130, not a real result
  aborted?: boolean; // closed because its shell was restarted or ended (exit 130 / the shell's code), not by the command finishing: never announced
};
const meta = (b: Block) => ({
  id: b.id, cmd: b.cmd, cwd: b.cwd, state: b.state, exit: b.exit, startedAt: b.startedAt,
  endedAt: b.endedAt, len: b.out.length, truncated: b.truncated, fullscreen: b.fullscreen, alt: b.alt === true, interrupted: b.interrupted === true, aborted: b.aborted === true,
});

// ---- sessions ---------------------------------------------------------------

type ShellState = 'none' | 'starting' | 'ready' | 'dead';
type Session = {
  id: string;
  shellName: 'zsh' | 'bash';
  shellState: ShellState;
  shellError: string;
  proc: ChildProcess | null;
  startup: string;
  cwd: string;
  python: string;
  epoch: number; // bumps on restart/close so late events from an old shell are ignored
  blocks: Block[];
  nextId: number;
  ran: boolean; // a command was ever run here (the initial session only follows the project folder while this is false)
  current: Block | null;
  snap: Snapshot | null; // what the shell announced for Tab completion (aliases, functions, builtins, PATH); never saved
  alt: (AltScreen & { block: Block }) | null; // a full-screen program is running: its raw output, bounded (core/altscreen.ts); never saved
  size: { cols: number; rows: number } | null; // the pty size while in the alternate screen (the terminal in the panel has its own); otherwise the shared one
  altSize: { cols: number; rows: number } | null; // the last size the panel's terminal asked for in THIS command: a program that leaves and enters again (less -> v -> vim) starts with it, not with the shared one; runtime only
};

const boot = Date.now(); // identifies this service run: ids restart after a restart, so the panel keys saved UI state on it
const sessions = new Map<string, Session>(); // insertion order = tab order
let sessionSeq = 0;
let initialId: string | null = null;
let cols = 100; // the panel's width, shared by every session
let rows = 30;

const configPath = dataDir ? join(dataDir, 'config.json') : null;
const readConfig = (): { shell?: string } => {
  if (!configPath) return {};
  const r = readRegularFile(configPath, 64 * 1024); // never blocks, even if something put a FIFO there
  try { return r.ok ? JSON.parse(r.bytes.toString('utf8')) : {}; } catch { return {}; }
};
const defaultShell = (): 'zsh' | 'bash' => (process.platform === 'darwin' && existsSync('/bin/zsh') ? 'zsh' : 'bash');
const configuredShell = (): 'zsh' | 'bash' => { const c = readConfig().shell; return c === 'bash' ? 'bash' : c === 'zsh' ? 'zsh' : defaultShell(); };

/** An executable by name: the usual absolute places first, then every folder of the service's PATH. Null when there is none (a container image without zsh, say). */
const which = (name: string, usual: readonly string[]): string | null => {
  for (const p of usual) if (existsSync(p)) return p;
  for (const d of (process.env.PATH ?? '').split(':')) if (d.startsWith('/') && existsSync(join(d, name))) return join(d, name);
  return null;
};
const findPython = (): string => which('python3', ['/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3']) ?? 'python3';
const shellPath = (name: 'zsh' | 'bash'): string | null => which(name, [`/bin/${name}`, `/usr/bin/${name}`, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`]);
const findShell = (name: 'zsh' | 'bash'): string => shellPath(name) ?? name;
/** The shells this machine has (the panel offers only those). */
const availableShells = (): ('zsh' | 'bash')[] => (['zsh', 'bash'] as const).filter((n) => shellPath(n) !== null);
/** The shell to really start: the one asked for, or bash when zsh was asked for and is not installed (a saved tab or a panel setting from a Mac, opened in a Linux container). */
const usableShell = (name: 'zsh' | 'bash'): 'zsh' | 'bash' => (name === 'zsh' && shellPath('zsh') === null && shellPath('bash') !== null ? 'bash' : name);
const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const isDirAsync = async (p: string) => { try { return (await statAsync(p)).isDirectory(); } catch { return false; } };

// Tab completion (core/complete.ts + service/complete.ts). The folder it completes in: the session's last known one; if it is gone, the
// project's, then home.
const completer = createCompleter();
let projectDir = '';
const git = createGitService(); // the context line above the editor (see service/gitstatus.ts)

let host: ReturnType<typeof createServiceHost> | null = null;
try { host = createServiceHost({ env: process.env }); } catch { host = null; }
let eventsSent = 0;
let eventErrors = 0;

// ---- persistence --------------------------------------------------------------

let storeId = boot; // see the header: stays the same across restarts while the saved state is restored
let overflowIds: string[] = []; // valid saved tabs left out because more than 8 exist (kept in meta.json; never adopted again)
let restoreInfo = { persistence: false, restored: 0, ignored: 0, newlyIgnored: 0, ignoredIds: [] as string[], adopted: [] as string[], bad: 0, interrupted: 0 };
const produce = (name: string): string | null => {
  if (name === META_FILE) return serializeMeta({ store: storeId, seq: sessionSeq, order: [...sessions.keys()], initial: initialId, savedAt: Date.now(), overflow: overflowIds });
  const id = sessionIdOfFile(name);
  const s = id ? sessions.get(id) : undefined;
  return s ? serializeSession(s, sessions.size, Date.now()) : null; // a tab that was closed meanwhile is simply skipped
};
// TERMBLOCKS_PERSIST_DEBOUNCE_MS: only for tests (the smoke shortens it so a kill -9 lands in the middle of a write).
const store: Store | null = dataDir ? openStore(join(dataDir, 'termblocks-state'), { produce, debounceMs: Number(process.env.TERMBLOCKS_PERSIST_DEBOUNCE_MS) || 1000 }) : null;
restoreInfo.persistence = !!store;
// Saved commands: their own folder next to termblocks-state (<data dir>/saved-commands), their own file; the tab state's format is not touched.
const savedSvc = createSavedService({ dataDir, debounceMs: Number(process.env.TERMBLOCKS_PERSIST_DEBOUNCE_MS) || 100 });

// Events only say "something changed" (tiny, <= ~10/s for all sessions together); the panel pulls the text.
// That keeps a flood of output inside the host's event limits.
let altGen = 0;
const dirty = new Map<string, Set<number>>();
// What a full-screen program writes is pulled by the panel (GET /raw); this only says "there is more", at most ~20 times a second for all sessions together
// (leading edge: the first one goes at once, so a key pressed in vim shows quickly; the host allows 30 events a second in all, 'blocks' ones included).
const rawDirty = new Map<string, number>();
let rawTimer: NodeJS.Timeout | null = null;
const sendRaw = () => {
  if (!rawDirty.size) { rawTimer = null; return; }
  const items = [...rawDirty].map(([sessionId, total]) => ({ sessionId, id: sessions.get(sessionId)?.alt?.block.id ?? 0, total }));
  rawDirty.clear();
  eventsSent++;
  host?.emit('raw', { items } as never).catch(() => { eventErrors++; });
  rawTimer = setTimeout(sendRaw, 50);
  rawTimer.unref();
};
const notifyRaw = (s: Session) => {
  if (!s.alt || !host) return;
  rawDirty.set(s.id, s.alt.buf.total());
  if (!rawTimer) sendRaw();
};
let listChanged = false;
let notifyTimer: NodeJS.Timeout | null = null;
let rev = 0;
const notify = (s: Session | null, id?: number, list = false) => {
  rev++;
  if (s) {
    let set = dirty.get(s.id);
    if (!set) { set = new Set(); dirty.set(s.id, set); }
    if (id !== undefined) set.add(id);
    store?.mark(sessionFile(s.id));
  }
  if (list) { listChanged = true; store?.mark(META_FILE); }
  if (notifyTimer || !host) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    const changes = [...dirty].flatMap(([sid, ids]) => {
      const s = sessions.get(sid);
      if (!s) return [];
      const changed = [...ids].map((i) => s.blocks.find((b) => b.id === i)).filter((b): b is Block => !!b).map(meta);
      return [{ sessionId: sid, ready: s.shellState === 'ready', changed }];
    });
    const sessionsChanged = listChanged;
    dirty.clear();
    listChanged = false;
    eventsSent++;
    host!.emit('blocks', { rev, boot, sessionsChanged, changes } as never).catch(() => { eventErrors++; });
  }, 100);
};

const total = (s: Session) => s.blocks.reduce((n, b) => n + b.out.length, 0);
const caps = () => capsFor(sessions.size);
const trim = (s: Session) => {
  const c = caps();
  while (s.blocks.length > c.blocks || total(s) > c.chars) {
    const i = s.blocks.findIndex((b) => b !== s.current);
    if (i === -1) break;
    s.blocks.splice(i, 1);
  }
};
// A session opening or closing changes everyone's share.
const trimAll = () => { for (const s of sessions.values()) { const before = s.blocks.length; trim(s); if (s.blocks.length !== before) notify(s); } };

/** The program left the alternate screen (or the command ended, or the shell went away): the block is a normal one again, the screen is dropped, the pty size goes back to the shared one. */
const endAlt = (s: Session, commandEnded = false) => {
  if (commandEnded) s.altSize = null; // the next command starts from the shared size again
  const a = s.alt;
  if (!a) return;
  s.alt = null;
  a.block.alt = false;
  if (s.size) { s.size = null; sendSize(s); }
  notify(s, a.block.id);
};

const closeBlock = (s: Session, b: Block, code: number, aborted = false) => {
  endAlt(s, true);
  if (aborted) b.aborted = true;
  b.state = 'done';
  b.exit = code;
  b.endedAt = Date.now();
  b.out = b.out.replace(/ {20,}\r+$/, ''); // zsh PROMPT_SP filler at the end
  if (s.current === b) s.current = null;
  notify(s, b.id);
};

const makeParser = (s: Session, myEpoch: number) => createStreamParser({
  output: (text) => {
    if (myEpoch !== s.epoch) return;
    if (s.shellState === 'starting') { if (s.startup.length < 20_000) s.startup += text; return; }
    // Only text between C and D belongs to a block; whatever a theme prints after D is dropped.
    const b = s.current;
    if (!b || b.state !== 'running') return; // the parser already drops alt-screen output
    const room = caps().blockChars - b.out.length;
    if (room <= 0) { if (!b.truncated) { b.truncated = true; notify(s, b.id); } return; }
    b.out += text.length > room ? text.slice(0, room) : text;
    if (text.length > room) b.truncated = true;
    notify(s, b.id);
  },
  cmdStart: () => {
    if (myEpoch !== s.epoch || !s.current || s.current.state !== 'pending') return;
    s.current.state = 'running';
    s.current.startedAt = Date.now();
    notify(s, s.current.id);
  },
  cmdEnd: (code, dir) => {
    if (myEpoch !== s.epoch) return;
    if (dir) s.cwd = dir;
    git.invalidate(s.cwd); // a command just ended here: whatever it did to the repository shows at the next ask
    if (s.shellState === 'starting') { s.shellState = 'ready'; notify(s, undefined, true); return; }
    const b = s.current;
    // A command that used the full screen may have died in raw mode (kill -9): put the tty's basics back (relay side, `T`) before the next command.
    if (b?.fullscreen) restoreTty(s);
    // D without C is an empty line or a comment: the block closes with no output.
    if (b) closeBlock(s, b, b.state === 'pending' ? 0 : code);
    notify(s, undefined, true);
  },
  snapshot: (b64) => {
    if (myEpoch !== s.epoch) return;
    const snap = decodeSnapshot(b64); // never shown: the stream parser already took it out of the output
    if (snap) s.snap = snap;
  },
  fullscreen: (on) => {
    if (myEpoch !== s.epoch) return;
    const b = s.current;
    if (!on) { endAlt(s); return; }
    if (!b || b.state !== 'running' || s.alt) return; // only a command that is running can own the screen
    b.fullscreen = true;
    b.alt = true;
    s.alt = { ...startAlt(++altGen), block: b }; // (a new entry, even in the same block, is a new generation)
    if (s.altSize) { s.size = { ...s.altSize }; sendSize(s); } // the panel's terminal keeps its size between entries and sends it only when it changes: the pty follows it at once
    notify(s, b.id);
  },
  raw: (text) => {
    if (myEpoch !== s.epoch || !s.alt) return;
    s.alt.buf.append(text);
    notifyRaw(s);
  },
});

// Closing a shell: the relay hangs up the shell and its foreground job (SIGHUP, then SIGKILL after 0.5 s). If the relay
// itself is stuck, it is killed after 1.5 s (the shell then gets the hangup from the closing pty anyway).
const stopShell = (s: Session) => {
  s.epoch++;
  if (s.alt) { s.alt.block.alt = false; s.alt = null; }
  s.size = null;
  s.altSize = null;
  const p = s.proc;
  s.proc = null;
  if (!p) return;
  try { p.kill('SIGTERM'); } catch { /* already gone */ }
  const t = setTimeout(() => { if (p.exitCode === null && p.signalCode === null) { try { p.kill('SIGKILL'); } catch { /* gone */ } } }, 1500);
  t.unref();
};

const startShell = (s: Session, dir: string, asked: 'zsh' | 'bash') => {
  stopShell(s);
  const name = usableShell(asked);
  s.shellName = name; // (asked zsh, not installed: bash; the tab says bash from now on)
  s.shellError = '';
  s.startup = '';
  s.shellState = 'starting';
  s.snap = null; // the new shell announces its own at its first prompt
  if (s.current) closeBlock(s, s.current, 130, true);
  s.cwd = dir && isDir(dir) ? dir : homedir();
  s.python = findPython();
  const myEpoch = s.epoch;

  const bin = findShell(name);
  const args = name === 'zsh' ? ['-l', '-i', '-o', 'no_zle'] : ['--noediting', '-l', '-i'];
  const info = (() => { try { return userInfo(); } catch { return null; } })();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    PAGER: 'cat',
    GIT_PAGER: 'cat',
    OC_TERMBLOCKS: '1',
    LANG: process.env.LANG ?? (process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8'), // (a Debian image has C.UTF-8 and no en_US: with a locale it lacks, the shell falls back to plain C and non-ASCII names become '?')
    SHELL: bin,
    ...(info ? { USER: process.env.USER ?? info.username, LOGNAME: process.env.LOGNAME ?? info.username } : {}),
  };
  const child = spawn(s.python, [join(here, 'ptyrelay.py'), String(cols), String(rows), s.cwd, '--', bin, ...args], {
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    env,
  });
  s.proc = child;
  const decoder = new StringDecoder('utf8');
  const feed = makeParser(s, myEpoch);
  child.stdout!.on('data', (d: Buffer) => feed(decoder.write(d)));
  child.stderr!.on('data', (d: Buffer) => { if (myEpoch === s.epoch && s.startup.length < 20_000) s.startup += `[stderr] ${d}`; });
  child.on('error', (e) => {
    if (myEpoch !== s.epoch) return;
    s.shellState = 'dead';
    s.shellError = `Cannot run ${s.python}: ${e.message}`;
    notify(s, undefined, true);
  });
  child.on('exit', (code) => {
    if (myEpoch !== s.epoch) return;
    s.shellState = 'dead';
    s.shellError = s.shellError || `Shell ended (exit ${code ?? '?'})`;
    if (s.current) closeBlock(s, s.current, code ?? 1, true);
    notify(s, undefined, true);
  });
  // Our hooks go in after the user's rc files ran: the shell reads this as its first input.
  child.stdin!.write(`source '${join(here, 'shell', `init.${name}`)}'\n`);
  notify(s, undefined, true);
};

const writeShell = (s: Session, data: string) => { if (s.proc?.stdin?.writable) s.proc.stdin.write(data); };
const clampSize = (c: number, r: number) => {
  cols = Math.max(20, Math.min(500, Math.floor(c) || cols));
  rows = Math.max(5, Math.min(200, Math.floor(r) || rows));
};
const sendSize = (s: Session) => {
  const ctl = s.proc?.stdio[3] as NodeJS.WritableStream | undefined;
  const z = s.size ?? { cols, rows };
  if (ctl?.writable) ctl.write(`R ${z.cols} ${z.rows}\n`);
};

/** Asks the relay to switch the pty's basic flags back on (canonical input, signals…): see restore_tty in ptyrelay.py. Nothing is sent to the shell. */
const restoreTty = (s: Session) => {
  const ctl = s.proc?.stdio[3] as NodeJS.WritableStream | undefined;
  if (ctl?.writable) ctl.write('T\n');
};

const run = (s: Session, cmd: string): Block => {
  s.ran = true;
  const b: Block = {
    id: s.nextId++, cmd, cwd: s.cwd, state: 'pending', exit: null, startedAt: Date.now(), endedAt: null,
    out: '', truncated: false, fullscreen: false,
  };
  s.blocks.push(b);
  s.current = b;
  trim(s);
  // A multi-line command goes in as one unit, so the shell reports one block for it.
  const unit = cmd.includes('\n') ? `eval "$(cat <<'__OC_EOF__'\n${cmd}\n__OC_EOF__\n)"` : cmd;
  writeShell(s, `${unit}\n`);
  notify(s, b.id);
  return b;
};

// ---- session list -----------------------------------------------------------

const openSession = (dir: string, shell?: 'zsh' | 'bash'): Session | null => {
  if (sessions.size >= MAX_SESSIONS) return null;
  const s: Session = {
    id: `s${++sessionSeq}`, shellName: shell ?? configuredShell(), shellState: 'none', shellError: '', proc: null, startup: '', cwd: homedir(),
    python: '', epoch: 0, blocks: [], nextId: 1, ran: false, current: null, snap: null, alt: null, size: null, altSize: null,
  };
  sessions.set(s.id, s);
  if (initialId === null) initialId = s.id;
  trimAll(); // everyone's share just shrank
  startShell(s, dir, s.shellName);
  return s;
};
/** Where a restored tab's shell starts: its last folder; a tab nobody used yet follows the project; a folder that is gone falls back to the project, then home. */
const restoredDir = (s: Session, panelDir: unknown): string => {
  const project = typeof panelDir === 'string' && isDir(panelDir) ? panelDir : homedir();
  if (!s.ran && s.id === initialId) return project;
  return isDir(s.cwd) ? s.cwd : project;
};
const defaultSession = (): Session | undefined => (initialId ? sessions.get(initialId) : undefined) ?? sessions.values().next().value;

/** Closes one session and its shell. The service never ends up with none: the last one is replaced by a fresh shell. */
const closeSession = (s: Session): Session | null => {
  const dir = s.cwd;
  stopShell(s);
  sessions.delete(s.id);
  dirty.delete(s.id);
  git.forgetSession(s.id);
  store?.remove(sessionFile(s.id));
  if (initialId === s.id) initialId = null;
  let created: Session | null = null;
  if (sessions.size === 0) created = openSession(dir);
  if (initialId === null) initialId = sessions.keys().next().value ?? null;
  trimAll(); // everyone's share just grew (nothing to trim, but the rule stays in one place)
  notify(null, undefined, true);
  return created;
};

// ---- the shell's own history file, read only (Ctrl-R, optional, off in the panel unless the owner turns it on) ------

/** Where that shell keeps its history: $HISTFILE of the service's environment if it is an absolute path, else the shell's default.
 *  (A HISTFILE set only inside the owner's rc files is not visible from here: the default location is used.) The path never
 *  comes from a request, so this cannot be used to read another file. */
const histfilePath = (shell: 'zsh' | 'bash'): string => {
  const env = process.env.HISTFILE;
  if (env && isAbsolute(env)) return env;
  const zdot = process.env.ZDOTDIR && isAbsolute(process.env.ZDOTDIR) ? process.env.ZDOTDIR : homedir();
  return shell === 'zsh' ? join(zdot, '.zsh_history') : join(homedir(), '.bash_history');
};
const HISTFILE_REPLY_CHARS = 1_500_000; // the host takes at most 8 MB per answer
const readHistfile = (shell: 'zsh' | 'bash') => {
  const path = histfilePath(shell);
  const source = path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path;
  // readRegularFile never blocks: a FIFO / socket / device in that place is refused without being opened (see safefile.ts)
  const r = readRegularFile(path, HISTFILE_TAIL_BYTES, true);
  if (!r.ok) return { available: false, reason: r.reason, source, shell, entries: [] as string[], truncated: false };
  const parsed = parseHistfile(r.bytes, shell, r.partial);
  let chars = 0;
  const entries: string[] = [];
  for (const e of parsed.entries) { chars += e.length + 8; if (chars > HISTFILE_REPLY_CHARS) break; entries.push(e); }
  return { available: true, reason: '', source, shell, entries, truncated: parsed.truncated || entries.length < parsed.entries.length || r.partial };
};

// ---- snapshots --------------------------------------------------------------

const snapshot = (s: Session, withOut: boolean) => ({
  sessionId: s.id,
  rev,
  boot,
  shell: s.shellName,
  shells: availableShells(),
  state: s.shellState,
  error: s.shellError,
  cwd: s.cwd,
  cols,
  rows,
  busy: !!s.current,
  blocks: s.blocks.map((b) => (withOut ? { ...meta(b), out: b.out } : meta(b))),
  diag: { python: s.python, startup: s.startup.slice(0, 4000), eventsSent, eventErrors, pid: s.proc?.pid ?? null, totalChars: total(s), sessions: sessions.size, caps: caps(), restore: restoreInfo, persist: store ? { enabled: true, ...store.stats() } : { enabled: false } },
});
const everything = (withOut: boolean) => ({
  boot, store: storeId, restore: restoreInfo, max: MAX_SESSIONS, initial: defaultSession()?.id ?? null, caps: caps(),
  sessions: [...sessions.values()].map((s) => snapshot(s, withOut)),
});

// ---- http -------------------------------------------------------------------

type Json = Record<string, unknown>;
const send = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
// A request body is read as BYTES (chunks are Buffers, never turned into text one by one: a multi-byte character split between two chunks stays whole) and decoded as UTF-8
// once, at the end. The limit counts bytes. A body over it is still read to the end and thrown away (never kept in memory), so the answer (413) can be sent and the
// client does not see a reset; only a body that goes on past DRAIN_MAX is cut off.
const BODY_MAX_DEFAULT = 2_000_000;
const BODY_MAX_INPUT = 1_000_000; // POST /input: the data is at most 65 536 characters, which is at most ~400 KB once JSON-escaped
const BODY_MAX_RESIZE = 65_536;
const DRAIN_MAX = 32 * 1024 * 1024;
const readBodyMax = (req: http.IncomingMessage, max: number) => new Promise<{ text: string; tooBig: boolean }>((resolve, reject) => {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let tooBig = false;
  req.on('data', (chunk: Buffer | string) => {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    bytes += buf.length;
    if (tooBig) { if (bytes > DRAIN_MAX) req.destroy(); return; }
    if (bytes > max) { tooBig = true; chunks.length = 0; return; }
    chunks.push(buf);
  });
  req.on('end', () => resolve({ text: tooBig ? '' : Buffer.concat(chunks, bytes).toString('utf8'), tooBig }));
  req.on('error', reject);
});
/** The byte limit for a POST to `path` (what each endpoint can legitimately carry). */
const bodyLimit = (path: string) => (path === '/input' ? BODY_MAX_INPUT : path === '/resize' ? BODY_MAX_RESIZE : BODY_MAX_DEFAULT);
const parse = (body: string): Json => {
  try { const v = JSON.parse(body || '{}'); return typeof v === 'object' && v !== null ? v : {}; } catch { return {}; }
};

/** The session a request is about: its sessionId (query or body), else the initial one. */
const target = (url: URL, body: Json): Session | { error: string; status: number } => {
  const asked = url.searchParams.get('sessionId') ?? (typeof body.sessionId === 'string' ? body.sessionId : null);
  if (asked) { const s = sessions.get(asked); return s ?? { error: `no such session: ${asked}`, status: 404 }; }
  return defaultSession() ?? { error: 'no session yet (call /attach first)', status: 404 };
};
const isFail = (x: Session | { error: string; status: number }): x is { error: string; status: number } => !(x as Session).blocks;
const shellOf = (v: unknown): 'zsh' | 'bash' | undefined => (v === 'bash' || v === 'zsh' ? v : undefined);
const dirOf = (v: unknown) => (typeof v === 'string' && v ? v : homedir());

const server = http.createServer(async (req, res) => {
  if (req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: 'unauthorized' });
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  try {
    if (url.pathname === '/health') return send(res, 200, { ok: true });

    // Saved commands: authenticated like everything else (the check at the top), never needs a session. The service only stores text.
    if (url.pathname === '/saved' || url.pathname === '/saved/delete') {
      if (req.method === 'GET' && url.pathname === '/saved') return send(res, 200, savedSvc.list());
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
      const got = await readBodyMax(req, SAVED_BODY_MAX);
      if (got.tooBig) return send(res, 413, { error: `body too large (at most ${SAVED_BODY_MAX} bytes)` });
      const r = await (url.pathname === '/saved' ? savedSvc.save(parse(got.text)) : savedSvc.delete(parse(got.text)));
      return send(res, r.status, r.body);
    }

    // GET: no body, the session comes from the query.
    if (req.method === 'GET') {
      if (url.pathname === '/sessions') return send(res, 200, everything(url.searchParams.get('outs') === '1'));
      const t = target(url, {});
      if (isFail(t)) return send(res, t.status, { error: t.error });
      if (url.pathname === '/state') return send(res, 200, snapshot(t, url.searchParams.get('outs') !== '0'));
      // Branch and state of the repository the session's shell is in (`{ repo: false }` anywhere else, or when git cannot answer in time).
      // The folder is the one the shell last reported, never something the request says.
      if (url.pathname === '/git') return send(res, 200, (await isDirAsync(t.cwd)) ? await git.get(t.id, t.cwd) : { repo: false });
      // What a full-screen program wrote (raw bytes, bounded), after absolute offset `from`. `reset` = that part is gone: start the terminal over.
      if (url.pathname === '/raw') {
        const fromQ = url.searchParams.get('from');
        const from = fromQ === null ? 0 : Number(fromQ);
        if (!Number.isSafeInteger(from) || from < 0) return send(res, 400, { error: 'from must be a non-negative integer' });
        const a = t.alt;
        const idQ = url.searchParams.get('id');
        if (idQ !== null && !(Number.isSafeInteger(Number(idQ)) && Number(idQ) >= 0)) return send(res, 400, { error: 'id must be a block number' });
        const genQ = url.searchParams.get('gen');
        const gen = genQ === null || genQ === '' ? null : Number(genQ);
        if (gen !== null && !(Number.isSafeInteger(gen) && gen >= 0)) return send(res, 400, { error: 'gen must be a non-negative integer' });
        if (!a || (idQ !== null && Number(idQ) !== a.block.id)) return send(res, 200, { active: false, id: null, gen: 0, seen: 0, from: 0, next: 0, total: 0, data: '', reset: false, more: false, cols, rows });
        const z = t.size ?? { cols, rows };
        return send(res, 200, { active: true, id: a.block.id, ...readAlt(a, from, gen), cols: z.cols, rows: z.rows });
      }
      if (url.pathname === '/histfile') return send(res, 200, readHistfile(t.shellName)); // the history file of this tab's shell, newest first
      if (url.pathname === '/out') {
        const b = t.blocks.find((x) => x.id === Number(url.searchParams.get('id')));
        if (!b) return send(res, 404, { error: 'no such block' });
        const from = Math.max(0, Number(url.searchParams.get('from')) || 0);
        return send(res, 200, { ...meta(b), sessionId: t.id, from, data: b.out.slice(from, from + OUT_PAGE) });
      }
      return send(res, 404, { error: 'not found' });
    }

    const got = await readBodyMax(req, bodyLimit(url.pathname));
    if (got.tooBig) return send(res, 413, { error: `body too large (at most ${bodyLimit(url.pathname)} bytes)` });
    const body = parse(got.text);

    // The panel says where it lives (project directory) and how wide it is; the first call creates the initial session.
    if (url.pathname === '/attach' && req.method === 'POST') {
      if (typeof body.cols === 'number' && typeof body.rows === 'number') { clampSize(body.cols, body.rows); for (const s of sessions.values()) sendSize(s); }
      const asked = typeof body.sessionId === 'string' ? sessions.get(body.sessionId) : defaultSession();
      if (typeof body.sessionId === 'string' && !asked) return send(res, 404, { error: `no such session: ${body.sessionId}` });
      if (typeof body.cwd === 'string' && body.cwd && isDir(body.cwd)) projectDir = body.cwd;
      if (!asked) openSession(dirOf(body.cwd), shellOf(body.shell));
      else if (asked.shellState === 'dead') startShell(asked, dirOf(body.cwd), shellOf(body.shell) ?? configuredShell());
      // Tabs restored from disk have no shell yet: they start now, each in its last folder (or the project's, or home).
      for (const r of sessions.values()) if (r.shellState === 'none') startShell(r, restoredDir(r, body.cwd), r.shellName);
      return send(res, 200, everything(true));
    }

    // A new session (tab). Past the limit: 409 with a message the panel shows as it is.
    if (url.pathname === '/sessions' && req.method === 'POST') {
      if (sessions.size >= MAX_SESSIONS) return send(res, 409, { error: limitMessage(), max: MAX_SESSIONS });
      const s = openSession(dirOf(body.cwd), shellOf(body.shell));
      if (!s) return send(res, 409, { error: limitMessage(), max: MAX_SESSIONS });
      return send(res, 200, { sessionId: s.id, ...everything(false) });
    }

    if (url.pathname === '/close' && req.method === 'POST') {
      const t = target(url, body);
      if (isFail(t)) return send(res, t.status, { error: t.error });
      if (t.current && body.force !== true) return send(res, 409, { error: 'a command is still running in this session', busy: true });
      const created = closeSession(t);
      return send(res, 200, { closed: t.id, created: created?.id ?? null, ...everything(false) });
    }

    const t = target(url, body);
    if (isFail(t)) return send(res, t.status, { error: t.error });

    // The initial session follows the project directory, but only while nobody ran anything in it (never move the user
    // under their feet: a shell that already ran commands keeps its folder, new tabs use the new directory).
    if (url.pathname === '/follow' && req.method === 'POST') {
      const dir = typeof body.cwd === 'string' ? body.cwd : '';
      const why = t.id !== defaultSession()?.id ? 'not the initial session'
        : !dir || !isDir(dir) ? 'not a directory'
        : t.ran || t.current ? 'commands already ran in this session'
        : dir === t.cwd ? 'already there' : '';
      if (why) return send(res, 200, { followed: false, reason: why, session: snapshot(t, false) });
      startShell(t, dir, t.shellName);
      return send(res, 200, { followed: true, session: snapshot(t, true) });
    }

    if (url.pathname === '/restart' && req.method === 'POST') {
      const name = shellOf(body.shell) ?? t.shellName;
      // Atomic, asynchronous, and never opens config.json itself (a FIFO there would block a plain write): see writeFileAtomic
      if (configPath && dataDir) void writeFileAtomic(dataDir, 'config.json', JSON.stringify({ shell: name })).catch(() => undefined); // not fatal
      startShell(t, typeof body.cwd === 'string' ? body.cwd : t.cwd, name);
      return send(res, 200, snapshot(t, true));
    }

    if (url.pathname === '/run' && req.method === 'POST') {
      const cmd = typeof body.cmd === 'string' ? body.cmd.replace(/\r\n/g, '\n').replace(/\n+$/, '') : '';
      if (!cmd.trim()) return send(res, 400, { error: 'empty command' });
      if (t.shellState !== 'ready') return send(res, 409, { error: t.shellState === 'starting' ? 'shell is starting' : 'shell is not running' });
      if (t.current) return send(res, 409, { error: 'a command is still running' });
      return send(res, 200, { ...meta(run(t, cmd)), sessionId: t.id });
    }

    // One entry point for the editor: the service knows if a command is running, the panel may be a few
    // hundred ms behind. Idle shell -> new block; busy -> the text is input for the running program.
    if (url.pathname === '/submit' && req.method === 'POST') {
      const text = typeof body.cmd === 'string' ? body.cmd.replace(/\r\n/g, '\n').replace(/\n+$/, '') : '';
      if (t.shellState === 'dead' || t.shellState === 'none') return send(res, 409, { error: 'shell is not running' });
      if (t.current) { writeShell(t, `${text}\n`); return send(res, 200, { mode: 'input', sessionId: t.id }); }
      if (!text.trim()) return send(res, 400, { error: 'empty command' });
      if (t.shellState !== 'ready') return send(res, 409, { error: 'shell is starting' });
      return send(res, 200, { mode: 'run', sessionId: t.id, block: meta(run(t, text)) });
    }

    // Raw bytes for the running program (answers to prompts, Ctrl-C = "\u0003"). Only this session's shell sees them.
    if (url.pathname === '/input' && req.method === 'POST') {
      if (typeof body.data !== 'string') return send(res, 400, { error: 'data must be a string' });
      if (body.data.length > INPUT_MAX) return send(res, 400, { error: `data can have at most ${INPUT_MAX} characters` });
      {
        writeShell(t, body.data);
        // Ctrl-C right after a submit can make the tty drop the not-yet-read command: the shell
        // then never reports C or D and the block would stay pending. An empty line makes it
        // print a prompt (so D) and frees the block.
        const pending = t.current;
        if (body.data.includes('\x03') && pending?.state === 'pending') {
          setTimeout(() => { if (t.current === pending && pending.state === 'pending') writeShell(t, '\n'); }, 400);
        }
      }
      return send(res, 200, { ok: true });
    }

    // Size is shared by all sessions (one panel width); with a sessionId only that shell is told.
    // While a full-screen program owns the screen, a resize that names the session is for THAT session only (the terminal in the panel has its own size);
    // the shared size is left alone and comes back when the program leaves.
    if (url.pathname === '/resize' && req.method === 'POST') {
      if (typeof body.cols !== 'number' || typeof body.rows !== 'number' || !Number.isFinite(body.cols) || !Number.isFinite(body.rows)) return send(res, 400, { error: 'cols and rows must be numbers' });
      const only = url.searchParams.get('sessionId') ?? (typeof body.sessionId === 'string' ? body.sessionId : null);
      // The terminal in the panel says `alt: true`: its size is for a full-screen program only. If that program is already gone (the request was late), it is
      // ignored: it must never become the shared size.
      if (body.alt === true && !t.alt) return send(res, 200, { ok: true, ignored: true, cols, rows });
      if (t.alt && (body.alt === true || only)) { // (`alt: true` is for the full-screen program of the target session even when the request names no session: it must never become the shared size)
        t.size = { cols: Math.max(2, Math.min(500, Math.floor(body.cols))), rows: Math.max(2, Math.min(200, Math.floor(body.rows))) };
        t.altSize = { ...t.size };
        sendSize(t);
        return send(res, 200, { ok: true, cols: t.size.cols, rows: t.size.rows, alt: true });
      }
      clampSize(body.cols, body.rows);
      for (const s of only ? [t] : sessions.values()) sendSize(s);
      return send(res, 200, { ok: true, cols, rows });
    }

    // Tab completion: paths from the session's folder, command names from what its shell announced and its PATH. Reads names only; it runs
    // nothing and answers within ~400 ms (`partial` says it ran out of time). The panel is expected to cancel what it no longer needs.
    if (url.pathname === '/complete' && req.method === 'POST') {
      const { line, cursor } = body;
      if (typeof line !== 'string' || line.length > MAX_LINE) return send(res, 400, { error: `line must be a string of at most ${MAX_LINE} characters` });
      if (typeof cursor !== 'number' || !Number.isInteger(cursor) || cursor < 0 || cursor > line.length) return send(res, 400, { error: 'cursor must be an integer from 0 to the length of line' });
      const cwd = (await isDirAsync(t.cwd)) ? t.cwd : projectDir && (await isDirAsync(projectDir)) ? projectDir : homedir();
      return send(res, 200, await completer.complete(line, cursor, { cwd, home: homedir(), snapshot: t.snap, envPath: process.env.PATH ?? '' }));
    }

    if (url.pathname === '/clear' && req.method === 'POST') {
      for (let i = t.blocks.length - 1; i >= 0; i--) if (t.blocks[i] !== t.current) t.blocks.splice(i, 1);
      notify(t, undefined, true);
      return send(res, 200, snapshot(t, false));
    }

    return send(res, 404, { error: 'not found' });
  } catch (error) {
    return send(res, 500, { error: String((error as Error)?.message ?? error) });
  }
});

// ---- restore (before listening: nothing can ask while the files are being read) ---------------------------------

const restoreFromDisk = () => {
  if (!store) return;
  const files = store.load();
  let bad = 0;
  let metaDoc = null as ReturnType<typeof parseMeta>;
  const rawMeta = files.get(META_FILE);
  if (rawMeta !== undefined) { metaDoc = parseMeta(rawMeta); if (!metaDoc) { bad++; store.quarantine(META_FILE); } }
  const found = new Map<string, StoredSession>();
  for (const [name, text] of files) {
    const id = sessionIdOfFile(name);
    if (!id) continue;
    const doc = parseSession(text);
    if (!doc || doc.id !== id) { bad++; store.quarantine(name); continue; } // not understood: set aside, never tried again
    found.set(id, doc);
  }
  const plan = planRestore(metaDoc, found);
  for (const r of plan.sessions) {
    sessions.set(r.id, {
      id: r.id, shellName: r.shell, shellState: 'none', shellError: '', proc: null, startup: '', cwd: r.cwd, python: '', epoch: 0,
      blocks: r.blocks.map((b) => ({ ...b })), nextId: r.nextId, ran: r.ran, current: null, snap: null, alt: null, size: null, altSize: null,
    });
  }
  sessionSeq = plan.seq;
  overflowIds = plan.overflow;
  initialId = plan.initial;
  if (plan.store !== null) storeId = plan.store;
  restoreInfo = { persistence: true, restored: plan.sessions.length, ignored: plan.ignored, newlyIgnored: plan.newlyIgnored, ignoredIds: plan.ignoredIds, adopted: plan.adopted, bad, interrupted: plan.sessions.reduce((n, r) => n + r.interrupted, 0) };
  if (plan.ignored || bad) console.error(`blocks: restored ${plan.sessions.length} tab(s); ${plan.ignored} more than the limit left on disk; ${bad} unreadable file(s) set aside`);
  // The files now say what is in memory (interrupted blocks, caps, a store id): write them once, soon.
  if (sessions.size || bad || !metaDoc) { store.mark(META_FILE); for (const id of sessions.keys()) store.mark(sessionFile(id)); }
};
restoreFromDisk();

server.listen(port, '127.0.0.1');
// Leaving: ask every relay to hang up its shell (they finish within ~2 s on their own: SIGHUP, then SIGKILL on the group),
// and only exit once they are gone. If one is stuck, SIGKILL it directly after 2.5 s (its shell then gets the pty hangup).
let leaving = false;
const bye = () => {
  if (leaving) return;
  leaving = true;
  // Save first (what is running right now is saved as running: the next start turns it into "interrupted"), at most 2 s.
  let saved = !store;
  if (store) void store.flush(2000, [META_FILE, ...[...sessions.keys()].map(sessionFile)]).finally(() => { saved = true; });
  let savedDone = false;
  void savedSvc.flush(2000).finally(() => { savedDone = true; });
  const procs = [...sessions.values()].map((s) => s.proc).filter((p): p is ChildProcess => !!p && p.exitCode === null && p.signalCode === null);
  for (const s of sessions.values()) stopShell(s);
  killAllGit();
  server.close();
  let waited = 0;
  const tick = setInterval(() => {
    waited += 50;
    const left = procs.filter((p) => p.exitCode === null && p.signalCode === null);
    if (waited === 2500) for (const p of left) { try { p.kill('SIGKILL'); } catch { /* gone */ } }
    if ((!left.length && saved && savedDone) || waited >= 3000) { clearInterval(tick); process.exit(0); }
  }, 50);
};
process.on('SIGTERM', bye);
process.on('SIGINT', bye);
