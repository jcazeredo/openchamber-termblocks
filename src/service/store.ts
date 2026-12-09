// Files for the persisted state (see core/persist.ts for what goes in them). The directory is ours alone (0700) and so are the
// files (0600): command output can hold secrets. Nothing here ever logs file contents.
//
// Writing is asynchronous and never on the path of the pty output: `mark(name)` only notes that a file changed; a timer (a
// throttle, so a flood of output still writes about once per `debounceMs`) later asks `produce(name)` for the text at that
// moment and writes it ATOMICALLY: temp file in the same directory, fsync, rename over the target. A `kill -9` at any instant
// leaves either the old file or the new one, never half of one; stale temp files are removed when the store opens.

import { chmodSync, mkdirSync, readdirSync, renameSync, unlinkSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { join } from 'node:path';

import { isStoreFile } from '../core/persist.ts';
import { readRegularFile } from './safefile.ts';

/** The three calls the writer needs (replaceable in tests to simulate a crash between the temp file and the rename). */
export type FsApi = {
  open: (path: string, flags: string, mode: number) => Promise<{ writeFile: (data: string) => Promise<void>; sync: () => Promise<void>; close: () => Promise<void> }>;
  rename: (from: string, to: string) => Promise<void>;
  unlink: (path: string) => Promise<void>;
};
const realFs: FsApi = { open: (p, f, m) => fsp.open(p, f, m), rename: (a, b) => fsp.rename(a, b), unlink: (p) => fsp.unlink(p) };

let tmpSeq = 0;
/**
 * Writes `<dir>/<name>` atomically and without ever opening the target: a temp file with a unique name in the same directory (0600,
 * fsync'd), then rename over the target. If the target is a FIFO (or anything else) the rename simply replaces that directory entry,
 * so nothing can block waiting for a reader. Asynchronous. Rejects on failure (the caller decides what that means), leaving no temp file.
 */
export const writeFileAtomic = async (dir: string, name: string, text: string, fs: FsApi = realFs): Promise<void> => {
  const tmp = join(dir, `.${name}.${process.pid}.${++tmpSeq}.tmp`);
  let opened = false;
  try {
    const fh = await fs.open(tmp, 'wx', 0o600); // 'wx': never follows or reuses an existing name
    opened = true;
    try { await fh.writeFile(text); await fh.sync(); } finally { await fh.close(); }
    await fs.rename(tmp, join(dir, name));
  } catch (e) {
    if (opened) { try { await fs.unlink(tmp); } catch { /* the next start cleans it */ } }
    throw e;
  }
};

export type StoreStats = { writes: number; errors: number; removed: number; lastWriteAt: number | null; pending: number };
export type Store = {
  /** Reads every file of ours (and removes stale temp files). Name -> text; a file that cannot be read is simply missing. */
  load: () => Map<string, string>;
  /** Renames a file that could not be understood to `<name>.bad`, so it is not tried again (kept for the owner to look at). */
  quarantine: (name: string) => void;
  mark: (name: string) => void;
  remove: (name: string) => void;
  /** Writes what is pending now (or everything in `names`) and waits, but never longer than maxMs. */
  flush: (maxMs: number, names?: readonly string[]) => Promise<void>;
  stats: () => StoreStats;
};

const MAX_FILE_BYTES = 64 * 1024 * 1024;
const isTemp = (name: string) => name.startsWith('.') && name.endsWith('.tmp');

export const openStore = (
  dir: string,
  opts: { produce: (name: string) => string | null; debounceMs?: number; fs?: FsApi; /** which file names are ours (default: the tab state's: meta.json and session-*.json) */ accept?: (name: string) => boolean },
): Store | null => {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
  } catch { return null; } // cannot keep state here: the caller runs from memory only
  const fs = opts.fs ?? realFs;
  const accept = opts.accept ?? isStoreFile;
  const delay = Math.max(0, Math.min(10_000, opts.debounceMs ?? 1000));
  const dirty = new Set<string>();
  const removed = new Set<string>();
  const stats: StoreStats = { writes: 0, errors: 0, removed: 0, lastWriteAt: null, pending: 0 };
  let timer: NodeJS.Timeout | null = null;
  let chain: Promise<void> = Promise.resolve();

  const atomicWrite = (name: string, text: string) => writeFileAtomic(dir, name, text, fs);

  const runOnce = async () => {
    while (dirty.size || removed.size) {
      for (const name of [...removed]) {
        removed.delete(name);
        try { await fs.unlink(join(dir, name)); stats.removed++; } catch (e) { if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') stats.errors++; }
      }
      const failed: string[] = [];
      for (const name of [...dirty]) {
        dirty.delete(name);
        if (removed.has(name)) continue; // closed while waiting
        let text: string | null = null;
        try { text = opts.produce(name); } catch { stats.errors++; }
        if (text === null) continue;
        try { await atomicWrite(name, text); stats.writes++; stats.lastWriteAt = Date.now(); } catch { stats.errors++; failed.push(name); }
      }
      if (failed.length) { for (const n of failed) dirty.add(n); schedule(); return; } // try again after the delay, not in a tight loop
    }
  };
  const drain = (): Promise<void> => {
    chain = chain.then(runOnce, runOnce);
    return chain;
  };
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => { timer = null; void drain(); }, delay);
    timer.unref();
  }

  return {
    load: () => {
      const files = new Map<string, string>();
      let names: string[] = [];
      try { names = readdirSync(dir); } catch { return files; }
      for (const name of names) {
        if (isTemp(name)) { try { unlinkSync(join(dir, name)); } catch { /* gone */ } continue; }
        if (!accept(name)) continue;
        // Never blocks: a FIFO or any non-regular file under one of our names is "unreadable" (set aside as .bad by the caller),
        // as is a file too big to be ours.
        const r = readRegularFile(join(dir, name), MAX_FILE_BYTES);
        files.set(name, r.ok ? r.bytes.toString('utf8') : '');
      }
      return files;
    },
    quarantine: (name) => { try { renameSync(join(dir, name), join(dir, `${name}.bad`)); } catch { /* gone */ } },
    mark: (name) => { removed.delete(name); dirty.add(name); stats.pending = dirty.size; schedule(); },
    remove: (name) => { dirty.delete(name); removed.add(name); schedule(); },
    flush: async (maxMs, names) => {
      if (timer) { clearTimeout(timer); timer = null; }
      for (const n of names ?? []) { removed.delete(n); dirty.add(n); }
      const done = drain();
      let t: NodeJS.Timeout | undefined;
      await Promise.race([done, new Promise<void>((r) => { t = setTimeout(r, Math.max(0, maxMs)); })]);
      clearTimeout(t);
    },
    stats: () => ({ ...stats, pending: dirty.size + removed.size }),
  };
};
