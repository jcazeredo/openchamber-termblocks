// What the service writes to disk so tabs and blocks survive a restart. Pure: text in, text out, no I/O, so it is
// testable in node. The files are written by src/service/store.ts (atomic: temp file + rename).
//
//   meta.json            { v, store, seq, order, initial }            the list of tabs
//   session-sN.json      { v, id, shell, cwd, nextId, ran, blocks }   one per tab (its blocks and its last folder)
//
// Rules: the same memory caps as in RAM (capsFor); a block that was running (or waiting to run) when the service stopped
// comes back as "interrupted" (finished, exit 130, interrupted: true); `busy` and the shell state are never stored; a file
// that does not parse, or has another version, is ignored as a whole; a bad block inside a good file is dropped alone.
// Output text can hold secrets: nothing here logs content, and the files are written 0600 in a 0700 directory.

import { capsFor, MAX_SESSIONS, type Caps } from './sessions.ts';
import { safeHead } from './text.ts';

export const FORMAT = 1;
/** After a restore, block ids continue this far past the saved `nextId`: blocks made in the last moments before a crash may
 *  never have reached the disk, and their ids must not be handed to different blocks. */
export const ID_MARGIN = 1000;
export const INTERRUPTED_EXIT = 130;
export const CMD_STORE_MAX = 100_000;
/** Sanity limits for what a file may claim (a file edited by hand or damaged must not make the service count in the billions). */
export const SEQ_MAX = 999_999; // session ids are s1..s999999 (SID allows 6 digits)
export const NEXT_ID_MAX = 1_000_000_000; // block ids; ID_MARGIN is added on top, still a safe integer
export const CWD_MAX = 4096; // a path (PATH_MAX is 1024 on macOS, 4096 on Linux)
export const META_FILE = 'meta.json';
const SID = /^s\d{1,6}$/;
const SESSION_FILE = /^session-(s\d{1,6})\.json$/;
export const sessionFile = (id: string) => `session-${id}.json`;
/** The session id a file name belongs to, or null if it is not one of ours. */
export const sessionIdOfFile = (name: string): string | null => SESSION_FILE.exec(name)?.[1] ?? null;
export const isStoreFile = (name: string) => name === META_FILE || SESSION_FILE.test(name);
const seqOf = (id: string) => Number(id.slice(1));

export type StoredBlock = {
  id: number; cmd: string; cwd: string; state: 'pending' | 'running' | 'done'; exit: number | null;
  startedAt: number; endedAt: number | null; out: string; truncated: boolean; fullscreen: boolean; interrupted?: boolean;
};
export type StoredSession = {
  v: 1; id: string; shell: 'zsh' | 'bash'; cwd: string; nextId: number; ran: boolean; savedAt: number; blocks: StoredBlock[];
};
/** `overflow` (optional, added later; files written before it simply lack it): ids of valid session files that were left out because more
 *  than MAX_SESSIONS exist. They are never adopted as tabs, however many tabs are closed afterwards. */
export type StoredMeta = { v: 1; store: number; seq: number; order: string[]; initial: string | null; savedAt: number; overflow?: string[] };
export const OVERFLOW_MAX = 256; // ids remembered; a list from a file is cut to this

/** The parts of a live session that are saved (structural, so the service passes its own object). */
export type LiveSession = { id: string; shellName: 'zsh' | 'bash'; cwd: string; nextId: number; ran: boolean; blocks: readonly StoredBlock[] };

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);

/** Fits blocks into the caps: each block's text is cut to blockChars, then the oldest blocks go until count and size fit. The newest block always stays. */
export const capBlocks = (blocks: readonly StoredBlock[], caps: Caps): StoredBlock[] => {
  const out = blocks.map((b) => (b.out.length > caps.blockChars ? { ...b, out: safeHead(b.out, caps.blockChars), truncated: true } : b));
  let chars = out.reduce((n, b) => n + b.out.length, 0);
  let from = 0;
  while (out.length - from > 1 && (out.length - from > caps.blocks || chars > caps.chars)) chars -= out[from++]!.out.length;
  return out.slice(from);
};

export const serializeSession = (s: LiveSession, sessionCount: number, savedAt: number): string => {
  const caps = capsFor(sessionCount);
  const blocks = capBlocks(s.blocks.map((b) => ({
    id: b.id, cmd: safeHead(b.cmd, CMD_STORE_MAX), cwd: b.cwd, state: b.state, exit: b.exit, startedAt: b.startedAt, endedAt: b.endedAt,
    out: b.out, truncated: b.truncated, fullscreen: b.fullscreen, ...(b.interrupted ? { interrupted: true } : {}),
  })), caps);
  const doc: StoredSession = { v: FORMAT, id: s.id, shell: s.shellName, cwd: s.cwd, nextId: s.nextId, ran: s.ran, savedAt, blocks };
  return JSON.stringify(doc);
};
export const serializeMeta = (m: Omit<StoredMeta, 'v'>): string => JSON.stringify({ v: FORMAT, ...m, ...(m.overflow?.length ? { overflow: m.overflow.slice(0, OVERFLOW_MAX) } : { overflow: undefined }) } satisfies StoredMeta);

const readBlock = (raw: unknown): StoredBlock | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const b = raw as Record<string, unknown>;
  if (!isInt(b.id) || b.id < 1 || b.id > NEXT_ID_MAX || typeof b.cmd !== 'string' || typeof b.cwd !== 'string' || typeof b.out !== 'string') return null;
  if (b.state !== 'pending' && b.state !== 'running' && b.state !== 'done') return null;
  if (b.exit !== null && !isInt(b.exit)) return null;
  if (!isNum(b.startedAt) || (b.endedAt !== null && !isNum(b.endedAt))) return null;
  return {
    id: b.id, cmd: safeHead(b.cmd, CMD_STORE_MAX), cwd: safeHead(b.cwd, CWD_MAX), state: b.state, exit: b.exit as number | null, startedAt: b.startedAt, endedAt: b.endedAt as number | null,
    out: b.out, truncated: b.truncated === true, fullscreen: b.fullscreen === true, ...(b.interrupted === true ? { interrupted: true } : {}),
  };
};

const json = (text: string): Record<string, unknown> | null => {
  try { const v = JSON.parse(text); return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null; } catch { return null; }
};

/** null = not ours / corrupt / another version: the caller ignores the file. */
export const parseSession = (text: string): StoredSession | null => {
  const d = json(text);
  if (!d || d.v !== FORMAT || typeof d.id !== 'string' || !SID.test(d.id) || !Array.isArray(d.blocks)) return null;
  if (d.shell !== 'zsh' && d.shell !== 'bash') return null;
  if (typeof d.cwd !== 'string' || !isInt(d.nextId) || d.nextId < 1 || d.nextId > NEXT_ID_MAX) return null; // out of range = not ours: set aside
  const seen = new Set<number>();
  const blocks: StoredBlock[] = [];
  for (const raw of d.blocks) {
    const b = readBlock(raw);
    if (b && !seen.has(b.id) && b.id < d.nextId) { seen.add(b.id); blocks.push(b); } // an id at or past nextId would clash with a new block
  }
  return { v: FORMAT, id: d.id, shell: d.shell, cwd: safeHead(d.cwd, CWD_MAX), nextId: d.nextId, ran: d.ran === true, savedAt: isNum(d.savedAt) ? d.savedAt : 0, blocks };
};

export const parseMeta = (text: string): StoredMeta | null => {
  const d = json(text);
  if (!d || d.v !== FORMAT || !isInt(d.store) || !isInt(d.seq) || d.seq < 0 || d.seq > SEQ_MAX || !Array.isArray(d.order)) return null;
  const order = d.order.filter((x): x is string => typeof x === 'string' && SID.test(x));
  // `overflow` may be missing, not a list, or full of junk: whatever is not a valid id is dropped, never an error
  const overflow = Array.isArray(d.overflow) ? [...new Set(d.overflow.filter((x): x is string => typeof x === 'string' && SID.test(x)))].slice(0, OVERFLOW_MAX) : [];
  return { v: FORMAT, store: d.store, seq: d.seq, order: [...new Set(order)], ...(overflow.length ? { overflow } : {}), initial: typeof d.initial === 'string' && SID.test(d.initial) ? d.initial : null, savedAt: isNum(d.savedAt) ? d.savedAt : 0 };
};

/** A block that was not finished when the service stopped is not a result: it comes back finished, flagged as interrupted. */
export const interruptBlock = (b: StoredBlock, savedAt: number): StoredBlock => {
  if (b.state === 'done') return b;
  return { ...b, state: 'done', exit: INTERRUPTED_EXIT, endedAt: Math.max(b.startedAt, savedAt || b.startedAt), interrupted: true };
};

export type RestoredSession = {
  id: string; shell: 'zsh' | 'bash'; cwd: string; nextId: number; ran: boolean; blocks: StoredBlock[]; interrupted: number;
};
export type RestorePlan = {
  sessions: RestoredSession[]; order: string[]; initial: string | null; seq: number; store: number | null;
  /** tabs found on disk that were not restored (over the limit, or not listed in a valid meta.json): left alone, never brought back */
  ignored: number;
  ignoredIds: string[];
  /** valid session files that meta.json did not list but that fit, so they came back as tabs (a crash between two writes) */
  adopted: string[];
  /** the overflow to write into the new meta.json: everything valid that is left out (the old list, minus files that are gone, plus what overflowed now) */
  overflow: string[];
  /** how many of those overflowed only now (the panel says so once; the older ones were reported before) */
  newlyIgnored: number;
};

/**
 * What to bring back, from what was read.
 *   - The tabs listed in meta.json come first, in its order (at most MAX_SESSIONS).
 *   - A valid session file that meta.json does NOT list and that is NOT in its `overflow` is normally a tab that was just opened when
 *     the service died (its file reached the disk, the meta.json after it did not): it is ADOPTED while there is room (by id).
 *   - Whatever does not fit in MAX_SESSIONS is the OVERFLOW: left on disk untouched, remembered in the new meta.json (`overflow`), and
 *     from then on never adopted again, however many tabs are closed (that is what keeps "a tab I closed makes room" from
 *     resurrecting an old one). Ids in the old `overflow` whose file is gone are forgotten.
 *   - No usable meta.json: the first MAX_SESSIONS files by id, the rest is overflow.
 * Caps are applied for the number of tabs that remain, unfinished blocks are interrupted, and `seq` moves past every id ever used
 * (overflow included), so an id is never handed out again.
 */
export const planRestore = (meta: StoredMeta | null, found: ReadonlyMap<string, StoredSession>): RestorePlan => {
  const byId = (a: string, b: string) => seqOf(a) - seqOf(b);
  const fromMeta = (meta?.order ?? []).filter((id) => found.has(id));
  const oldOverflow = (meta?.overflow ?? []).filter((id) => found.has(id) && !fromMeta.includes(id));
  const adoptable = [...found.keys()].filter((id) => !fromMeta.includes(id) && !oldOverflow.includes(id)).sort(byId);
  const all = meta ? [...fromMeta, ...adoptable] : adoptable; // (no meta: every file is a candidate, in id order)
  const order = all.slice(0, MAX_SESSIONS);
  const adopted = meta ? order.filter((id) => !fromMeta.includes(id)) : [];
  const ignoredIds = [...found.keys()].filter((id) => !order.includes(id)).sort(byId); // = oldOverflow + what did not fit now
  const newlyIgnored = ignoredIds.filter((id) => !oldOverflow.includes(id)).length;
  const caps = capsFor(order.length);
  const sessions = order.map((id): RestoredSession => {
    const st = found.get(id)!;
    const blocks = capBlocks(st.blocks.map((b) => interruptBlock(b, st.savedAt)), caps);
    return { id, shell: st.shell, cwd: st.cwd, nextId: st.nextId + ID_MARGIN, ran: st.ran || st.blocks.length > 0, blocks, interrupted: st.blocks.filter((b) => b.state !== 'done').length };
  });
  const seq = Math.max(meta?.seq ?? 0, ...[...found.keys()].map(seqOf), 0);
  return { sessions, order, initial: meta?.initial && order.includes(meta.initial) ? meta.initial : order[0] ?? null, seq, store: meta?.store ?? null, ignored: ignoredIds.length, ignoredIds, adopted, overflow: ignoredIds.slice(0, OVERFLOW_MAX), newlyIgnored };
};
