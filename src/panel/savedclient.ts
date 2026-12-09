// The panel's calls to the service for saved commands, apart from main.ts so they can be tested without a DOM. Every call has a time limit: the host's
// serviceRequest takes no AbortSignal, so a call that does not answer is simply given up on (the answer, if it ever comes, is ignored) and the caller gets a plain
// "service not responding" instead of waiting for ever (the Save button used to stay on "Saving…").

import { parseSavedAnswer, type SavedCommand } from '../core/saved.ts';

export type SavedState = { commands: readonly SavedCommand[]; persistent: boolean; loaded: boolean; bad: number; error: string | null };
export type Call = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<{ status: number; json: any }>;
export const SERVICE_TIMEOUT_MS = 10_000;
export const NOT_RESPONDING = 'service not responding';

class TimedOut extends Error {}

/** `p`, or a rejection with TimedOut after `ms` (the timer is always cleared). */
export const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new TimedOut(NOT_RESPONDING)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });

export type SavedClientDeps = {
  call: Call;
  state: SavedState;
  toast: (text: string, ms?: number) => void;
  /** the shared list changed: redraw what shows it */
  changed: () => void;
  timeoutMs?: number;
};

export const createSavedClient = (d: SavedClientDeps) => {
  const ms = d.timeoutMs ?? SERVICE_TIMEOUT_MS;
  const st = d.state;
  const timed = (method: 'GET' | 'POST', path: string, body?: unknown) => withTimeout(d.call(method, path, body), ms);
  const apply = (json: unknown): boolean => {
    const a = parseSavedAnswer(json); // every item is checked again here: the panel trusts nothing it is sent
    if (!a) return false;
    st.commands = a.commands; st.persistent = a.persistent; st.bad = a.bad; st.loaded = true; st.error = null;
    d.changed();
    return true;
  };
  const why = (e: unknown) => (e instanceof TimedOut ? NOT_RESPONDING : 'Can’t reach the service');

  const load = async (): Promise<void> => {
    try {
      const r = await timed('GET', '/saved');
      if (r.status === 200 && apply(r.json)) return;
      st.error = 'Could not read the saved commands.';
    } catch (e) { st.error = why(e) === NOT_RESPONDING ? 'The service is not responding.' : 'Can’t reach the service.'; }
    st.loaded = true;
    d.changed();
  };
  const save = async (id: string | undefined, name: string, command: string): Promise<{ ok: boolean; error?: string; persisted?: boolean }> => {
    try {
      const r = await timed('POST', '/saved', { ...(id ? { id } : {}), name, command });
      if (r.status === 200 && apply(r.json)) {
        const persisted = r.json?.persisted === true;
        d.toast(persisted ? 'Saved' : st.persistent ? 'Saved, but writing the file failed: it is only in memory for now' : 'Saved in memory only: the service has no data folder, so it is lost when it stops', persisted ? 1700 : 5000);
        return { ok: true, persisted };
      }
      return { ok: false, error: typeof r.json?.error === 'string' ? r.json.error : `HTTP ${r.status}` };
    } catch (e) { return { ok: false, error: why(e) }; } // (if it did arrive after all, the next load shows it)
  };
  const del = async (id: string): Promise<boolean> => {
    try {
      const r = await timed('POST', '/saved/delete', { id });
      if (r.status === 200 && apply(r.json)) { d.toast('Deleted'); return true; }
      if (r.status === 404) { await load(); return true; } // already gone (another panel deleted it)
    } catch (e) { d.toast(`Could not delete: ${why(e)}`, 3500); return true; /* the toast says it: no second message */ }
    return false;
  };
  return { load, save, del, apply };
};
