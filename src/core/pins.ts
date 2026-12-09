// Pinned blocks: which blocks the owner starred, kept per tab, in host.storage under its own key. Nothing in the service's saved state
// changes: the pins are keyed by `boot` (the service's `store` id, stable while its saved state is restored, so block ids keep meaning the same
// blocks across a restart) + session id + block id, exactly like the fold state in core/collapse.ts, and are dropped for blocks that no longer exist.

export const PINS_KEY = 'pins1';
export const MAX_PINS = 200; // in all, newest first (the service keeps at most 200 blocks anyway)

export type PinsSaved = { v: 1; boot: number | null; sessions: Record<string, number[]> };

/** What was saved. Another `boot` means block ids belong to other blocks: nothing carries over. Anything odd is ignored, never an error. */
export const parsePins = (raw: unknown, boot: number | null): Map<string, Set<number>> => {
  const out = new Map<string, Set<number>>();
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Partial<PinsSaved>;
  if (r.v !== 1 || r.boot !== boot || typeof r.sessions !== 'object' || r.sessions === null) return out;
  let left = MAX_PINS;
  for (const [sid, ids] of Object.entries(r.sessions)) {
    if (!/^s\d{1,6}$/.test(sid) || !Array.isArray(ids)) continue;
    const set = new Set<number>();
    for (const id of ids) { if (left > 0 && Number.isInteger(id) && id > 0 && id < 1e9 && !set.has(id)) { set.add(id); left--; } }
    if (set.size) out.set(sid, set);
  }
  return out;
};

/** Only blocks that still exist, at most MAX_PINS in all (the newest first). */
export const serializePins = (pins: ReadonlyMap<string, ReadonlySet<number>>, live: ReadonlyMap<string, Iterable<number>>, boot: number | null): PinsSaved => {
  const sessions: Record<string, number[]> = {};
  let left = MAX_PINS;
  for (const [sid, ids] of live) {
    const mine = pins.get(sid);
    if (!mine || left <= 0) continue;
    const kept = [...new Set(ids)].filter((id) => mine.has(id)).sort((a, b) => b - a).slice(0, left);
    if (!kept.length) continue;
    sessions[sid] = kept.reverse();
    left -= kept.length;
  }
  return { v: 1, boot, sessions };
};

/** Where to put block `id` among `siblings` (ids, ascending) so the list stays in the order the blocks were run: the id it goes before, or null for the end. */
export const insertBefore = (siblings: readonly number[], id: number): number | null => siblings.find((s) => s > id) ?? null;

/** Drops, from the pinned set, the ids whose block is gone (the service keeps at most 200 blocks, "Clear" removes the finished ones); returns the ones dropped. */
export const prunePins = (pins: Set<number>, live: ReadonlySet<number> | { has: (id: number) => boolean }): number[] => {
  const dropped: number[] = [];
  for (const id of [...pins]) if (!live.has(id)) { pins.delete(id); dropped.push(id); }
  return dropped;
};

/** The heading of the pinned section and whether the section shows at all (an empty one does not). */
export const pinSection = (count: number): { label: string; visible: boolean } => ({ label: count > 0 ? `Pinned · ${count}` : 'Pinned', visible: count > 0 });

// ---- compact mode (a view preference, not tied to any block) ----------------------------------------------------------------------------
export const COMPACT_KEY = 'compact1';
export const parseCompact = (raw: unknown): boolean => typeof raw === 'object' && raw !== null && (raw as { v?: unknown }).v === 1 && (raw as { on?: unknown }).on === true;
export const serializeCompact = (on: boolean) => ({ v: 1, on });
