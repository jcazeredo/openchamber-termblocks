// Tab completion, the part that touches the disk. It only LISTS folders (readdir) and asks about names (stat): it never opens a
// file, never reads one, never runs anything. A FIFO or a device inside a folder is just a name here. Everything is asynchronous
// and under a time budget: when it runs out, what is already known comes back with `partial: true`, so the editor is never held.
//
// Why a stuck folder cannot hurt: a readdir on a dead network mount can never come back, and each one pins a thread of the pool that
// the service shares with its other file work. A request that gave up on one counts it as "stuck"; with two of them stuck nothing new
// is started until they come back (the answer is then empty and partial).

import { readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  commandItems, commonPrefix, emptyResult, matchNames, MAX_ITEMS, parseSnapshot, pathItem, SAFE_COMMAND, wordAt,
  type CompleteResult, type Item, type Snapshot, type Word,
} from '../core/complete.ts';

export type Ent = { name: string; dir: boolean; link: boolean };
export type StatInfo = { dir: boolean; exec: boolean };
export type Fs = { readdir: (path: string) => Promise<Ent[]>; stat: (path: string) => Promise<StatInfo | null> };

const realFs: Fs = {
  readdir: async (path) => (await readdir(path, { withFileTypes: true })).map((d) => {
    const known = d.isFile() || d.isDirectory() || d.isSymbolicLink() || d.isFIFO() || d.isSocket() || d.isBlockDevice() || d.isCharacterDevice();
    return { name: d.name, dir: d.isDirectory(), link: d.isSymbolicLink() || !known }; // a type the folder did not say: ask with stat
  }),
  stat: async (path) => { try { const st = await stat(path); return { dir: st.isDirectory(), exec: st.isFile() && (st.mode & 0o111) !== 0 }; } catch { return null; } },
};

export type CompleteEnv = { cwd: string; home: string; snapshot: Snapshot | null; envPath: string };
export type CompleterOptions = { fs?: Fs; budgetMs?: number; ttlMs?: number; maxRead?: number; maxStats?: number };

export const decodeSnapshot = (b64: string): Snapshot | null => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length > 200_000) return null;
  try { return parseSnapshot(Buffer.from(b64, 'base64').toString('utf8')); } catch { return null; }
};

const MAX_PATH_DIRS = 40;

export const createCompleter = (opts: CompleterOptions = {}) => {
  const fs = opts.fs ?? realFs;
  const budgetMs = opts.budgetMs ?? 400;
  const ttlMs = opts.ttlMs ?? 5000;
  const maxRead = opts.maxRead ?? 20_000; // entries taken from one folder
  const maxStats = opts.maxStats ?? 400; // stat calls for one request
  const dirCache = new Map<string, { at: number; ents: Ent[] }>();
  const statCache = new Map<string, { at: number; v: StatInfo | null }>();
  let stuck = 0;

  type Run = { deadline: number; partial: boolean; expired: boolean; stats: number }; // expired: out of time (or of stat calls): stop looking

  /** Waits for `p` until the deadline. A timeout, an error or a refusal gives `fallback`; only a timeout (or a refusal) marks the run partial. */
  const guard = <T>(run: Run, start: () => Promise<T>, fallback: T): Promise<T> => new Promise((done) => {
    const left = run.deadline - Date.now();
    if (left <= 0 || stuck >= 2) { run.partial = true; run.expired = true; return done(fallback); }
    let over = false;
    let p: Promise<T>;
    try { p = start(); } catch { return done(fallback); }
    const timer = setTimeout(() => {
      over = true;
      run.partial = true;
      run.expired = true;
      stuck++;
      p.then(() => { stuck--; }, () => { stuck--; });
      done(fallback);
    }, left);
    p.then((v) => { if (!over) { clearTimeout(timer); done(v); } }, () => { if (!over) { clearTimeout(timer); done(fallback); } });
  });

  const listDir = async (run: Run, dir: string): Promise<Ent[] | null> => {
    const hit = dirCache.get(dir);
    if (hit && Date.now() - hit.at < ttlMs) return hit.ents;
    const ents = await guard<Ent[] | null>(run, () => fs.readdir(dir), null);
    if (!ents) return null;
    let list = ents;
    if (list.length > maxRead) { list = list.slice(0, maxRead); run.partial = true; }
    dirCache.set(dir, { at: Date.now(), ents: list });
    if (dirCache.size > 200) for (const k of dirCache.keys()) { dirCache.delete(k); break; }
    return list;
  };

  const statMany = async (run: Run, paths: string[]): Promise<Array<StatInfo | null>> => {
    const now = Date.now();
    const out: Array<StatInfo | null | undefined> = paths.map((p) => { const c = statCache.get(p); return c && now - c.at < ttlMs ? c.v : undefined; });
    const todo = paths.map((p, i) => ({ p, i })).filter((x) => out[x.i] === undefined);
    for (let k = 0; k < todo.length; k += 16) {
      const batch = todo.slice(k, k + 16);
      if (run.stats + batch.length > maxStats) { run.partial = true; run.expired = true; break; }
      run.stats += batch.length;
      const got = await guard<Array<StatInfo | null | undefined>>(run, () => Promise.all(batch.map((x) => fs.stat(x.p))), batch.map(() => undefined));
      batch.forEach((x, j) => {
        const v = got[j];
        if (v === undefined) return; // not answered in time: unknown, not cached
        out[x.i] = v;
        statCache.set(x.p, { at: Date.now(), v });
      });
      if (statCache.size > 5000) statCache.clear();
    }
    return out.map((v) => v ?? null);
  };

  const completePath = async (run: Run, word: Word, env: CompleteEnv): Promise<Item[]> => {
    if (word.home) return [{ text: `${word.raw}/`, kind: 'dir', display: '~/' }]; // `cd ~` -> `cd ~/`
    const dir = word.dirText === '' ? env.cwd : resolve(env.cwd, word.dirText);
    const prefix = word.text.slice(word.dirText.length);
    const ents = await listDir(run, dir);
    if (!ents) return [];
    const byName = new Map(ents.map((e) => [e.name, e]));
    const matches = matchNames(prefix, ents.map((e) => e.name));
    const wantExec = word.role === 'command'; // ./scr| : folders and programs only
    const items: Item[] = [];
    for (let k = 0; k < matches.length && items.length < MAX_ITEMS; k += 32) {
      const batch = matches.slice(k, k + 32);
      const need = batch.filter((n) => { const e = byName.get(n); return e && !e.dir && (e.link || wantExec); });
      const infos = need.length ? await statMany(run, need.map((n) => resolve(dir, n))) : [];
      const info = new Map(need.map((n, i) => [n, infos[i]]));
      for (const n of batch) {
        if (items.length >= MAX_ITEMS) break;
        const e = byName.get(n);
        if (!e) { items.push(pathItem(word, n, true)); continue; } // ".."
        const st = info.get(n);
        const isDir = e.dir || (e.link && st?.dir === true);
        if (wantExec && !isDir && !(st?.exec === true)) continue;
        items.push(pathItem(word, n, isDir));
      }
      if (run.expired) break;
    }
    if (matches.length > MAX_ITEMS && items.length >= MAX_ITEMS) run.partial = true;
    return items;
  };

  const completeCommand = async (run: Run, word: Word, env: CompleteEnv): Promise<Item[]> => {
    const prefix = word.text;
    const snap = env.snapshot;
    const own = new Set<string>([...(snap?.aliases ?? []), ...(snap?.funcs ?? []), ...(snap?.builtins ?? [])]);
    const dirs: string[] = [];
    for (const d of snap?.path.length ? snap.path : env.envPath.split(':')) if (d.startsWith('/') && !dirs.includes(d) && dirs.length < MAX_PATH_DIRS) dirs.push(d);
    // Names in PATH folders that start like the typed text; the first folder that has a name decides (like the shell).
    const lists = await Promise.all(dirs.map((d) => listDir(run, d)));
    const where = new Map<string, string>();
    dirs.forEach((d, i) => {
      for (const e of lists[i] ?? []) if (!e.dir && e.name.startsWith(prefix) && !own.has(e.name) && !where.has(e.name) && SAFE_COMMAND.test(e.name)) where.set(e.name, d);
    });
    const names = [...where.keys()].sort();
    const exec: string[] = [];
    for (let k = 0; k < names.length; k += 32) {
      const batch = names.slice(k, k + 32);
      const infos = await statMany(run, batch.map((n) => resolve(where.get(n)!, n)));
      batch.forEach((n, i) => { if (infos[i]?.exec) exec.push(n); });
      if (run.expired) break;
    }
    const r = commandItems(prefix, { aliases: snap?.aliases ?? [], funcs: snap?.funcs ?? [], builtins: snap?.builtins ?? [], path: exec });
    if (r.truncated) run.partial = true;
    return r.items;
  };

  const complete = async (line: string, cursor: number, env: CompleteEnv): Promise<CompleteResult> => {
    const word = wordAt(line, cursor, env.home);
    if (!word || word.unsafe) return emptyResult(cursor);
    const run: Run = { deadline: Date.now() + budgetMs, partial: false, expired: false, stats: 0 };
    let items: Item[];
    let closing = word.nameQuote;
    if (word.role === 'command' && !word.pathy) {
      if (word.text === '') return emptyResult(cursor); // an empty line: nothing to offer
      items = await completeCommand(run, word, env);
      closing = '';
    } else items = await completePath(run, word, env);
    return {
      items, replaceFrom: word.from, replaceTo: word.to, common: commonPrefix(items.map((i) => i.text), word.nameQuote, Math.max(word.dirEnd, 0)), closing, partial: run.partial,
    };
  };

  return { complete };
};
