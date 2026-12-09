// The saved commands, kept by the service: a list in memory, and, when there is a data directory, in
// <data dir>/saved-commands/saved.json (the folder 0700, the file 0600, written atomically by the same writer as the tab state: temp file, fsync,
// rename; read with readRegularFile, which never blocks on a FIFO). Without a data directory NOTHING is written: the list lives in memory only
// and every answer says `persistent: false` so the panel can tell the owner it will not survive a restart.
//
// The service only stores text. It never runs, expands or interprets a saved command (expansion of {{parameters}} is the panel's, in core/params.ts,
// and what it makes is text for the editor). A file it cannot understand is renamed to saved.json.bad and the list starts empty.

import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import { parseSaved, remove, SAVED_FILE, serializeSaved, upsert, type Mutation, type SavedCommand } from '../core/saved.ts';
import { openStore, type FsApi, type Store } from './store.ts';

export type SavedAnswer = { v: 1; persistent: boolean; commands: SavedCommand[]; bad: number };
export type SavedService = {
  list: () => SavedAnswer;
  /** create (no id) or update (id) */
  save: (body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;
  delete: (body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;
  /** Writes what is pending, waiting at most maxMs (for a clean exit). */
  flush: (maxMs: number) => Promise<void>;
};

export const createSavedService = (opts: { dataDir: string | null; debounceMs?: number; fs?: FsApi; now?: () => number }): SavedService => {
  const now = opts.now ?? Date.now;
  let commands: SavedCommand[] = [];
  let bad = 0; // items (or a whole file) set aside when it was read
  const store: Store | null = opts.dataDir
    ? openStore(join(opts.dataDir, 'saved-commands'), { produce: () => serializeSaved(commands), debounceMs: opts.debounceMs ?? 100, fs: opts.fs, accept: (n) => n === SAVED_FILE })
    : null;
  if (store) {
    const text = store.load().get(SAVED_FILE);
    if (text !== undefined) {
      const parsed = text ? parseSaved(text) : null; // '' = unreadable (not a regular file, too big)
      if (!parsed) { bad = 1; store.quarantine(SAVED_FILE); } // not understood: set aside as saved.json.bad, never tried again
      else { commands = parsed.commands; bad = parsed.dropped; if (parsed.dropped) store.mark(SAVED_FILE); }
    }
  }
  const makeId = () => `c${randomBytes(6).toString('hex')}`;
  const answer = (): SavedAnswer => ({ v: 1, persistent: !!store, commands, bad });

  /** The change is in memory already; wait until it is on disk (or say it is not). */
  const persist = async (): Promise<boolean> => {
    if (!store) return false;
    store.mark(SAVED_FILE);
    await store.flush(3000, [SAVED_FILE]);
    return store.stats().pending === 0;
  };
  const apply = async (m: Mutation | { ok: true; commands: SavedCommand[] } | { ok: false; status: number; error: string }, item?: SavedCommand) => {
    if (!m.ok) return { status: m.status, body: { error: m.error } };
    commands = m.commands;
    bad = 0;
    const persisted = await persist();
    return { status: 200, body: { ...answer(), ...(item ? { item } : {}), persisted } };
  };

  return {
    list: answer,
    save: async (body) => {
      const m = upsert(commands, { id: body.id, name: body.name, command: body.command }, now(), makeId);
      return apply(m, m.ok ? m.item : undefined);
    },
    delete: async (body) => apply(remove(commands, body.id)),
    flush: async (maxMs) => { if (store) await store.flush(maxMs); }, // (only what is pending: an untouched list writes nothing)
  };
};
