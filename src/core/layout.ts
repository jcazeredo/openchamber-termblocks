// Pure logic for the split view: at most two panes, each showing ONE session (a tab). No DOM, so it is testable in node.
//
// A Layout lists the sessions shown, in pane order (1 = no split, 2 = split), which pane has the focus, how the space is
// shared (`ratio` = the share of the first pane) and how the panes are arranged:
//   'row'    side by side (the divider is vertical)
//   'column' one above the other (the divider is horizontal)
// A session is never in two panes at once.

import { pickActiveAfterClose } from './sessions.ts';

export type Orientation = 'row' | 'column';
export type Layout = { orientation: Orientation; ratio: number; panes: string[]; focused: number };

export const MAX_PANES = 2;
export const MIN_PANE_PX = 120; // no pane gets smaller than this (width for 'row', height for 'column')
export const DIVIDER_PX = 6; // thickness of the divider, not shared between the panes
export const SIDE_BY_SIDE_MIN_PX = 480; // narrower than this, a 'row' layout is shown as 'column'
export const RATIO_STEP = 0.02; // one arrow key press on the divider

const SID = /^s\d{1,6}$/;
const num = (n: unknown, dflt: number) => (typeof n === 'number' && Number.isFinite(n) ? n : dflt);

/** The share of the first pane, kept so both panes have at least `minPx`. If there is not room for two, it is 50/50. */
export const clampRatio = (ratio: number, totalPx: number, minPx = MIN_PANE_PX): number => {
  const r = num(ratio, 0.5);
  const usable = num(totalPx, 0) - DIVIDER_PX;
  if (usable < 2 * minPx) return 0.5;
  const lo = minPx / usable;
  return Math.min(1 - lo, Math.max(lo, r));
};
/** Dragging the divider by `deltaPx` from where it was when the drag started. */
export const ratioFromDrag = (startRatio: number, deltaPx: number, totalPx: number): number => {
  const usable = Math.max(1, num(totalPx, 0) - DIVIDER_PX);
  return clampRatio(num(startRatio, 0.5) + num(deltaPx, 0) / usable, totalPx);
};
/** An arrow key on the focused divider: dir -1 = towards the start (left/up), +1 = towards the end. */
export const nudgeRatio = (ratio: number, dir: -1 | 1, totalPx: number, step = RATIO_STEP): number => clampRatio(num(ratio, 0.5) + dir * step, totalPx);

/** In a narrow panel two columns are unusable: show them one above the other (the chosen orientation is kept for later). */
export const effectiveOrientation = (o: Orientation, widthPx: number): Orientation => (o === 'row' && num(widthPx, 0) < SIDE_BY_SIDE_MIN_PX ? 'column' : o);

export const emptyLayout = (): Layout => ({ orientation: 'row', ratio: 0.5, panes: [], focused: 0 });
export const single = (sid: string): Layout => ({ orientation: 'row', ratio: 0.5, panes: [sid], focused: 0 });
export const isSplit = (l: Layout) => l.panes.length === MAX_PANES;
export const focusedSession = (l: Layout): string | null => l.panes[l.focused] ?? l.panes[0] ?? null;
export const sameLayout = (a: Layout, b: Layout) => JSON.stringify(a) === JSON.stringify(b);

/** A tab was clicked: it goes into the focused pane; if it is already shown in the other pane, that pane gets the focus instead. */
export const showSession = (l: Layout, sid: string): Layout => {
  const at = l.panes.indexOf(sid);
  if (at >= 0) return l.focused === at ? l : { ...l, focused: at };
  if (!l.panes.length) return { ...l, panes: [sid], focused: 0 };
  return { ...l, panes: l.panes.map((p, i) => (i === l.focused ? sid : p)) };
};

/** The session the second pane should get when splitting: the most recent one (last in tab order) that is not already shown; null = open a new one. */
export const splitPick = (l: Layout, order: readonly string[]): string | null => {
  for (let i = order.length - 1; i >= 0; i--) if (!l.panes.includes(order[i]!)) return order[i]!;
  return null;
};
/** Split with `sid` in the second pane (focus moves to it). Already split: only the arrangement changes. */
export const splitLayout = (l: Layout, o: Orientation, sid: string): Layout => {
  if (isSplit(l)) return l.orientation === o ? l : { ...l, orientation: o };
  if (!l.panes.length || l.panes.includes(sid)) return l;
  return { orientation: o, ratio: 0.5, panes: [l.panes[0]!, sid], focused: 1 };
};
/** Undo the split without closing anything; the session of the focused pane stays. */
export const unsplit = (l: Layout): Layout => (isSplit(l) ? { ...l, panes: [l.panes[l.focused] ?? l.panes[0]!], focused: 0 } : l);

/**
 * A session is being closed (`order` is the tab order BEFORE closing). A pane that showed it gets another session that is not
 * shown yet (the right neighbour, else the left); if one session or none is left there is nothing to split.
 */
export const afterClose = (l: Layout, closing: string, order: readonly string[]): Layout => {
  const remaining = order.filter((id) => id !== closing);
  const at = l.panes.indexOf(closing);
  if (at < 0) return l;
  if (remaining.length === 0) return { ...l, panes: [], focused: 0 };
  if (remaining.length === 1) return single(remaining[0]!);
  const free = order.filter((id) => id === closing || !l.panes.includes(id)); // candidates, plus the closing one as the reference point
  const next = pickActiveAfterClose(free, closing, closing);
  if (next === null) return unsplit({ ...l, panes: l.panes.filter((p) => p !== closing), focused: 0 });
  return { ...l, panes: l.panes.map((p) => (p === closing ? next : p)) };
};

/** Brings a layout in line with the sessions that exist (some may have been closed elsewhere); `fallback` is used when no pane is left. */
export const reconcile = (l: Layout, existing: readonly string[], fallback: string | null): Layout => {
  const seen = new Set<string>();
  const panes = l.panes.filter((p) => existing.includes(p) && !seen.has(p) && !!seen.add(p)).slice(0, MAX_PANES);
  if (!panes.length) {
    const sid = fallback !== null && existing.includes(fallback) ? fallback : existing[0];
    return sid === undefined ? { ...l, panes: [], focused: 0 } : { ...single(sid), orientation: l.orientation, ratio: l.ratio };
  }
  const keepsFocus = panes.length === l.panes.length ? l.focused : 0;
  return { ...l, panes, focused: Math.min(keepsFocus, panes.length - 1) };
};

// ---- saving ---------------------------------------------------------------------------------------------------------

export type LayoutSaved = { v: 1; boot: number | null; orientation: Orientation; ratio: number; panes: string[]; focused: number };

export const serializeLayout = (l: Layout, boot: number | null): LayoutSaved => ({
  v: 1, boot, orientation: l.orientation, ratio: Math.round(l.ratio * 1000) / 1000, panes: [...l.panes], focused: l.focused,
});

/** Reads a saved layout; another `boot` (the service restarted) or anything odd gives null, and the caller starts from one pane. */
export const parseLayout = (raw: unknown, boot: number | null): Layout | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Partial<LayoutSaved>;
  if (r.v !== 1 || r.boot !== boot) return null;
  if (r.orientation !== 'row' && r.orientation !== 'column') return null;
  if (!Array.isArray(r.panes) || r.panes.length < 1 || r.panes.length > MAX_PANES) return null;
  if (!r.panes.every((p) => typeof p === 'string' && SID.test(p)) || new Set(r.panes).size !== r.panes.length) return null;
  const ratio = Math.min(0.9, Math.max(0.1, num(r.ratio, 0.5)));
  const focused = Number.isInteger(r.focused) && (r.focused as number) >= 0 && (r.focused as number) < r.panes.length ? (r.focused as number) : 0;
  return { orientation: r.orientation, ratio, panes: [...r.panes], focused };
};
