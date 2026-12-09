// Pure logic behind collapsing blocks: what the folded row shows, when a block folds by itself,
// and what is kept in storage. No DOM, so it is testable in node.

import { safeHead } from './text.ts';

export type Preview = { first: string; lines: number };
export type AutoCollapse = { enabled: boolean; minLines: number };
export type FoldSaved = { boot: number | null; items: Record<string, 0 | 1> };

export const PREVIEW_MAX = 200;
export const MAX_KEPT = 200; // the service keeps at most 200 blocks; so do we
export const DEFAULT_AUTO: AutoCollapse = { enabled: false, minLines: 30 };

// CSI (colors, cursor), OSC (title, hyperlinks; BEL or ST), charset selection and two-byte escapes.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\x1b[@-Z\\-_]/g;

/** One line of text without escape sequences or control characters (a tab becomes a space). */
export const cleanLine = (s: string): string => {
  let last = s;
  if (s.includes('\r')) { last = ''; for (const part of s.split('\r')) if (part) last = part; } // "10%\r50%" shows the latest piece
  return last.replace(ANSI, '').replace(/\t/g, ' ').replace(/[\x00-\x1f\x7f]/g, '');
};

export const clip = (s: string, max: number) => (s.length > max ? `${safeHead(s, Math.max(1, max - 1))}…` : s);

/**
 * The folded row: the first non-blank line (trimmed, without ANSI, cut to `max`) and the number of lines.
 * `lineAt` reads one line, so the caller never has to join a 1 MB output just to show one row.
 */
export const previewFromLines = (count: number, lineAt: (i: number) => string, max = PREVIEW_MAX): Preview => {
  let first = '';
  for (let i = 0; i < count; i++) {
    const t = cleanLine(lineAt(i)).trim();
    if (t) { first = t; break; }
  }
  return { first: clip(first, max), lines: count };
};

/** Same, from raw text (may contain ANSI). Trailing blank lines do not count. */
export const previewOfText = (text: string, max = PREVIEW_MAX): Preview => {
  const rows = text.split(/\r?\n/);
  while (rows.length && !cleanLine(rows[rows.length - 1]!).trim()) rows.pop();
  return previewFromLines(rows.length, (i) => rows[i]!, max);
};

export type ToggleClick = {
  onFold: boolean; // the arrow
  onControl: boolean; // any other button (copy, run again, ...)
  onCmdText: boolean; // the click landed on the command text
  detail: number; // MouseEvent.detail: 1 single click, 2 double click (selects a word), 3 triple (a line)
  selectionInCmd: boolean; // a non-empty selection that lies entirely inside this block's command text
};
/**
 * What a click on a block header does. now = toggle; wait = toggle unless a second click follows (a double-click on the
 * command selects a word and must not fold it); no = nothing. A selection elsewhere (cmd+A, output text) never blocks it.
 */
export const toggleDecision = (c: ToggleClick): 'now' | 'wait' | 'no' => {
  if (c.onFold) return 'now'; // the arrow always works
  if (c.onControl || c.selectionInCmd) return 'no';
  if (c.onCmdText) return c.detail > 1 ? 'no' : 'wait';
  return 'now';
};

export const PENDING_TOGGLE_MS = 250;
export type PendingToggle = {
  /** Toggle later, unless cancelled first or `alive()` says the block is gone when the time comes. Replaces an earlier one. */
  schedule: (fire: () => void, alive?: () => boolean, ms?: number) => void;
  cancel: () => void;
  readonly pending: boolean;
};
/**
 * The toggle a click on the command text waits for (so a double-click can select a word instead). One per block: at most
 * one is pending, anything that changes the fold state by another path must `cancel()` it, and the timers are injected so
 * it is testable without a browser.
 */
export const createPendingToggle = (setTimer: (fn: () => void, ms: number) => unknown, clearTimer: (handle: unknown) => void): PendingToggle => {
  let handle: unknown;
  let has = false;
  const cancel = () => {
    if (!has) return;
    has = false;
    clearTimer(handle);
    handle = undefined;
  };
  return {
    schedule(fire, alive = () => true, ms = PENDING_TOGGLE_MS) {
      cancel();
      has = true;
      handle = setTimer(() => {
        has = false;
        handle = undefined;
        if (alive()) fire();
      }, ms);
    },
    cancel,
    get pending() { return has; },
  };
};

export const linesLabel = (n: number): string => (n <= 0 ? 'no output' : n === 1 ? '1 line' : `${n.toLocaleString('en-US')} lines`);

/** Opt-in rule: a finished, successful block with more than `minLines` lines folds by itself. */
export const shouldAutoCollapse = (m: { state: string; exit: number | null }, lines: number, cfg: AutoCollapse): boolean =>
  cfg.enabled && m.state === 'done' && m.exit === 0 && lines > cfg.minLines;

export const normalizeAuto = (raw: unknown): AutoCollapse => {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const n = typeof r.minLines === 'number' && Number.isFinite(r.minLines) ? Math.round(r.minLines) : DEFAULT_AUTO.minLines;
  return { enabled: r.enabled === true, minLines: Math.max(1, Math.min(100_000, n)) };
};

/** Reads what was saved. Another `boot` means the service restarted: its block ids belong to other blocks, so nothing carries over. */
export const parseFold = (raw: unknown, boot: number | null): Map<number, boolean> => {
  const out = new Map<number, boolean>();
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Partial<FoldSaved>;
  if (r.boot !== boot || typeof r.items !== 'object' || r.items === null) return out;
  for (const [k, v] of Object.entries(r.items)) {
    const id = Number(k);
    if (Number.isInteger(id) && id > 0 && (v === 0 || v === 1)) out.set(id, v === 1);
  }
  return out;
};

/** What goes to storage: only blocks that still exist (never more than MAX_KEPT, newest first). */
export const serializeFold = (fold: ReadonlyMap<number, boolean>, live: Iterable<number>, boot: number | null): FoldSaved => {
  const ids = [...new Set(live)].filter((id) => fold.has(id)).sort((a, b) => b - a).slice(0, MAX_KEPT);
  const items: Record<string, 0 | 1> = {};
  for (const id of ids) items[String(id)] = fold.get(id) ? 1 : 0;
  return { boot, items };
};

// ---- several sessions (tabs): fold state is kept per session id, under its own storage key ------------------------
// The first version of the key ("collapse", block ids only) is not migrated: it is cosmetic and simply ignored.

export const FOLD_KEY = 'collapse2';
export type FoldAllSaved = { v: 2; boot: number | null; sessions: Record<string, Record<string, 0 | 1>> };

export const parseFoldAll = (raw: unknown, boot: number | null): Map<string, Map<number, boolean>> => {
  const out = new Map<string, Map<number, boolean>>();
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Partial<FoldAllSaved>;
  if (r.v !== 2 || r.boot !== boot || typeof r.sessions !== 'object' || r.sessions === null) return out;
  for (const [sid, items] of Object.entries(r.sessions)) {
    const m = parseFold({ boot, items }, boot);
    if (/^s\d{1,6}$/.test(sid) && m.size) out.set(sid, m);
  }
  return out;
};

/** Only blocks that still exist, never more than MAX_KEPT in total (newest first inside each session). */
export const serializeFoldAll = (
  folds: ReadonlyMap<string, ReadonlyMap<number, boolean>>, live: ReadonlyMap<string, Iterable<number>>, boot: number | null,
): FoldAllSaved => {
  const sessions: Record<string, Record<string, 0 | 1>> = {};
  let left = MAX_KEPT;
  for (const [sid, ids] of live) {
    const fold = folds.get(sid);
    if (!fold || left <= 0) continue;
    const kept = serializeFold(fold, ids, boot).items;
    const keys = Object.keys(kept).sort((a, b) => Number(b) - Number(a)).slice(0, left);
    if (!keys.length) continue;
    sessions[sid] = Object.fromEntries(keys.map((k) => [k, kept[k]!]));
    left -= keys.length;
  }
  return { v: 2, boot, sessions };
};
