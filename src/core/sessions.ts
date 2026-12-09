// Pure logic for several shells ("sessions", shown as tabs): memory caps, which tab becomes active when one closes,
// what a tab shows, names. No DOM, no I/O, so it is testable in node and shared by the service and the panel.

export const MAX_SESSIONS = 8;
export const TOTAL_BLOCKS = 200; // blocks kept across all sessions
export const TOTAL_CHARS = 6_000_000; // output characters kept across all sessions
export const BLOCK_CHARS = 1_000_000; // output kept for one block (and never more than the session's share)

export type Caps = { blocks: number; chars: number; blockChars: number };

/**
 * Memory ceilings for ONE session when `sessions` are open: the totals above divided evenly. Recomputed whenever a
 * session opens or closes (the service trims the oldest finished blocks to fit). 1 session: 200 blocks / 6 MB / 1 MB
 * per block; 8 sessions: 25 blocks / 750 000 chars / 750 000 per block.
 */
export const capsFor = (sessions: number): Caps => {
  const n = Math.max(1, Math.floor(sessions) || 1);
  const chars = Math.max(1, Math.floor(TOTAL_CHARS / n));
  return { blocks: Math.max(1, Math.floor(TOTAL_BLOCKS / n)), chars, blockChars: Math.min(BLOCK_CHARS, chars) };
};

export const limitMessage = (max = MAX_SESSIONS) => `Limit of ${max} sessions reached. Close a tab to open another.`;

/** The tab to show after `closing` is gone. Closing another tab keeps the active one; closing the active one picks the right neighbour, else the left. */
export const pickActiveAfterClose = (order: readonly string[], closing: string, active: string | null): string | null => {
  const rest = order.filter((id) => id !== closing);
  if (!rest.length) return null;
  if (active !== null && active !== closing && rest.includes(active)) return active;
  const i = order.indexOf(closing);
  if (i < 0) return active !== null && rest.includes(active) ? active : rest[0]!;
  return rest[Math.min(i, rest.length - 1)]!;
};

export type TabBlock = { state: string; exit: number | null; interrupted?: boolean };
/** What a tab shows, derived from its blocks (never stored): spinning while something runs, red dot if the last finished command failed. */
export const tabState = (blocks: readonly TabBlock[]): { busy: boolean; failed: boolean } => {
  const busy = blocks.some((b) => b.state !== 'done');
  let failed = false;
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (blocks[i]!.state !== 'done') continue;
    failed = !blocks[i]!.interrupted && blocks[i]!.exit !== null && blocks[i]!.exit !== 0; // cut short by a service restart: not a failure
    break;
  }
  return { busy, failed };
};

/**
 * After a service restart (OpenChamber restarts it) the panel's tabs mean nothing and the new service has no shell until
 * somebody attaches. The panel attaches again when the service lists no session, or lists another run (`boot`) than the one
 * it knew, or lists tabs restored from disk that have no shell yet (`idle`). With saved state restored the sessions are
 * already there after a restart, but their shells only start at the next attach.
 */
export const needsReattach = (
  listed: { boot: number | null; count: number; idle?: boolean },
  known: { known: boolean; boot: number | null },
): boolean => listed.count === 0 || listed.idle === true || (known.known && listed.boot !== known.boot);

export const NAME_MAX = 40;
/** A name typed by the user: whitespace collapsed, cut to NAME_MAX; empty means "go back to the automatic name" (null). */
export const normalizeName = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return t || null;
};
/** Automatic tab name: the folder the shell is in. */
export const autoName = (cwdShort: string): string => {
  const parts = cwdShort.split('/').filter(Boolean);
  return parts.length ? parts[parts.length - 1]! : '/';
};

export type TabsSaved = { v: 1; boot: number | null; names: Record<string, string>; active: string | null };
const SID = /^s\d{1,6}$/;

/** Saved tab names and the active tab; another `boot` means the service restarted and its session ids mean something else. */
export const parseTabs = (raw: unknown, boot: number | null): { names: Map<string, string>; active: string | null } => {
  const out = { names: new Map<string, string>(), active: null as string | null };
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Partial<TabsSaved>;
  if (r.v !== 1 || r.boot !== boot) return out;
  if (typeof r.names === 'object' && r.names !== null) {
    for (const [k, v] of Object.entries(r.names)) { const n = normalizeName(v); if (SID.test(k) && n) out.names.set(k, n); }
  }
  if (typeof r.active === 'string' && SID.test(r.active)) out.active = r.active;
  return out;
};
export const serializeTabs = (names: ReadonlyMap<string, string>, live: Iterable<string>, active: string | null, boot: number | null): TabsSaved => {
  const ids = new Set(live);
  const o: Record<string, string> = {};
  for (const [k, v] of names) if (ids.has(k)) o[k] = v;
  return { v: 1, boot, names: o, active: active !== null && ids.has(active) ? active : null };
};
