// "A command you were waiting for has ended": the decision, the text and the grouping, with no DOM and no host in it (the panel plugs
// `host.toast` and `host.setBadge` in, see panel/main.ts). The panel is the only place that can show a toast: the service has no way to.
//
// What counts: a block that finished by itself after more than the limit (10 s by default, 0 = off), whether it worked or not, while the
// panel is not the thing you are looking at (hidden, or without focus) or the block belongs to a tab that is not shown. Never: a block
// that was restored from disk, one that was cut short by a shell restart or exit, one that the service marked "interrupted".
// What it shows: one short line (the command cut to ~60 characters, ✓ or ✕ with the exit code, the duration). Never the output.
// The command may hold a secret, so nothing here logs it or sends it anywhere: it only goes to the local toast.

import { safeHead, wellFormed } from './text.ts';

export const DEFAULT_AFTER_SEC = 10;
export const MAX_AFTER_SEC = 86_400;
export const MIN_GAP_MS = 2000; // at most one toast in this time; more finishes in between become one summary
export const CMD_SHOWN = 60; // characters of the command shown in the toast
export const BADGE_MAX = 999; // what the host accepts (GUEST_BADGE_MAX, contract.d.ts): more is shown as 999

export type NotifyPrefs = { afterSec: number };
export const defaultNotifyPrefs = (): NotifyPrefs => ({ afterSec: DEFAULT_AFTER_SEC });

/** What was saved (`{ v: 1, afterSec }`); anything else, or a value out of range, is the default (never an error). */
export const parseNotifyPrefs = (raw: unknown): NotifyPrefs => {
  const d = defaultNotifyPrefs();
  if (typeof raw !== 'object' || raw === null || (raw as { v?: unknown }).v !== 1) return d;
  const n = (raw as { afterSec?: unknown }).afterSec;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > MAX_AFTER_SEC) return d;
  return { afterSec: Math.round(n) };
};
export const serializeNotifyPrefs = (p: NotifyPrefs) => ({ v: 1, afterSec: p.afterSec });

export type Finished = {
  sessionId: string;
  blockId: number;
  cmd: string;
  exit: number | null;
  startedAt: number;
  endedAt: number | null;
  /** it was running when the service stopped (restored from disk) */
  interrupted?: boolean;
  /** the service closed it because the shell was restarted or ended */
  aborted?: boolean;
};

export const durationOf = (f: Finished): number => (f.endedAt === null ? 0 : Math.max(0, f.endedAt - f.startedAt));

/** Is this finished block worth a notice, as far as the block itself and the limit go? (Whether the panel is in view is decided apart.) */
export const worthNotifying = (f: Finished, prefs: NotifyPrefs): boolean => {
  if (prefs.afterSec <= 0) return false;
  if (f.interrupted || f.aborted) return false;
  if (f.endedAt === null || f.exit === null) return false;
  return durationOf(f) > prefs.afterSec * 1000;
};

export const formatDuration = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
};

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b./g;

/** The command as one short line: no escape sequences or control characters, runs of spaces collapsed, cut safely, "…" when cut. */
export const shortCommand = (cmd: string, max = CMD_SHOWN): string => {
  const lines = wellFormed(cmd).replace(ANSI, '').split(/\r\n|\r|\n/).map((l) => l.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  let first = lines[0] ?? '';
  const more = lines.length > 1;
  if (first.length > max || (more && first.length > max - 2)) first = `${safeHead(first, max - 1).trimEnd()}…`;
  else if (more) first = `${first} …`;
  return first;
};

export type Notice = { kind: 'success' | 'error'; message: string };

export const noticeFor = (f: Finished): Notice => {
  const ok = f.exit === 0;
  const what = shortCommand(f.cmd) || '(command)';
  const dur = formatDuration(durationOf(f));
  return ok ? { kind: 'success', message: `✓ ${what} · ${dur}` } : { kind: 'error', message: `✕ exit ${String(f.exit)} · ${what} · ${dur}` };
};

export const summaryNotice = (list: readonly Finished[]): Notice => {
  const failed = list.filter((f) => f.exit !== 0).length;
  return { kind: failed ? 'error' : 'success', message: `${list.length} commands finished${failed ? ` (${failed} failed)` : ''}` };
};

export type NotifierDeps = {
  toast: (notice: Notice) => void;
  /** a count, or null to clear it */
  badge: (count: number | null) => void;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  gapMs?: number;
};

export type Verdict = 'ignored' | 'seen' | 'notified';

/**
 * Keeps what the owner has not looked at yet: the badge is the number of such commands (all tabs), and the toasts are rationed (one per
 * gap; what finishes meanwhile is told together, "N commands finished"). `seen()` is called when the owner looks at the panel.
 */
export const createNotifier = (deps: NotifierDeps) => {
  const gap = deps.gapMs ?? MIN_GAP_MS;
  const unseen = new Map<string, Finished>(); // "session:block" -> the command
  let pending: Finished[] = [];
  let lastToast = -Infinity;
  let timer: unknown = null;
  let shownBadge: number | null = null;

  const key = (f: Finished) => `${f.sessionId}:${f.blockId}`;
  const paintBadge = () => {
    const n = unseen.size ? Math.min(unseen.size, BADGE_MAX) : null; // (the count itself keeps going; only what is shown is capped)
    if (n === shownBadge) return;
    shownBadge = n;
    deps.badge(n);
  };
  const dropTimer = () => { if (timer !== null) { deps.clearTimer(timer); timer = null; } };
  const flush = () => {
    timer = null;
    const list = pending;
    pending = [];
    if (!list.length) return;
    lastToast = deps.now();
    deps.toast(list.length === 1 ? noticeFor(list[0]!) : summaryNotice(list));
  };

  return {
    /** A block finished. `inView`: the panel is visible and focused AND this block's tab is shown in a pane. */
    finished: (f: Finished, prefs: NotifyPrefs, inView: boolean): Verdict => {
      if (!worthNotifying(f, prefs)) return 'ignored';
      if (inView) return 'seen';
      if (unseen.has(key(f))) return 'notified'; // told already (the same block reported twice)
      unseen.set(key(f), f);
      paintBadge();
      const wait = lastToast + gap - deps.now();
      if (wait <= 0 && timer === null && !pending.length) { lastToast = deps.now(); deps.toast(noticeFor(f)); } else {
        pending.push(f);
        if (timer === null) timer = deps.setTimer(flush, Math.max(0, wait));
      }
      return 'notified';
    },
    /** The owner is looking at these tabs (the panel is visible and focused): what finished there is seen. `null` = every tab. */
    seen: (sessions: ReadonlySet<string> | null) => {
      for (const [k, f] of unseen) if (!sessions || sessions.has(f.sessionId)) unseen.delete(k);
      pending = sessions === null ? [] : pending.filter((f) => !sessions.has(f.sessionId));
      if (!pending.length) dropTimer();
      paintBadge();
    },
    /** A tab was closed: nothing of it is waiting to be seen. */
    forget: (sessionId: string) => {
      for (const [k, f] of unseen) if (f.sessionId === sessionId) unseen.delete(k);
      pending = pending.filter((f) => f.sessionId !== sessionId);
      if (!pending.length) dropTimer();
      paintBadge();
    },
    unseenCount: () => unseen.size,
    pendingCount: () => pending.length,
    /** The badge is gone from the host (e.g. it cleared it when the panel was opened): say it again on the next change. */
    resetBadge: () => { shownBadge = null; },
  };
};
