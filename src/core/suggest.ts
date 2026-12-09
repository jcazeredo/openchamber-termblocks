// The history list and the "ghost" suggestion (grey text after what is being typed). Pure: no DOM, no I/O.
//
// Privacy: the history is the owner's own commands, kept in the panel's memory (and, as before, in host.storage). Nothing here
// sends it anywhere or logs it.

export const HISTORY_MAX = 5000;
export const HISTORY_ENTRY_MAX = 4000; // a pasted script is not worth suggesting

/** What the panel knows about a block, for the history. */
export type HistoryBlock = { cmd: string; startedAt: number };

/** Commands of the blocks of all tabs, most recent first (by start time; a tie keeps the later block first). */
export const commandsNewestFirst = (blocks: readonly HistoryBlock[]): string[] =>
  blocks.map((b, i) => ({ cmd: b.cmd, t: b.startedAt, i })).sort((a, b) => b.t - a.t || b.i - a.i).map((x) => x.cmd);

/**
 * One list from several sources, each already newest first, in priority order (the first source's commands come before the
 * second's). Trailing blanks are dropped, empty ones and over-long ones are skipped, an exact duplicate keeps only its first
 * (= most recent / highest priority) place. At most HISTORY_MAX.
 */
export const dedupeHistory = (...sources: readonly (readonly string[])[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const src of sources) {
    for (const raw of src) {
      const c = raw.replace(/\s+$/, '');
      if (!c || c.length > HISTORY_ENTRY_MAX || seen.has(c)) continue;
      seen.add(c);
      out.push(c);
      if (out.length >= HISTORY_MAX) return out;
    }
  }
  return out;
};

export type Suggestion = { /** what to add after the typed text */ rest: string; /** the history entry it comes from */ from: string };

/**
 * The most recent history entry that starts with `text` (exact prefix, case-sensitive first; failing that, ignoring case, in
 * which case only the part after the typed text is offered so the owner's own letters stay as typed). Never the same as the
 * text, never for empty or multi-line text, and an entry with several lines is never offered (it cannot be shown on one line).
 * `history` is newest first.
 */
export const suggestFor = (text: string, history: readonly string[]): Suggestion | null => {
  if (!text || text.includes('\n')) return null;
  const take = (h: string): Suggestion => ({ rest: h.slice(text.length), from: h });
  for (const h of history) if (h.length > text.length && !h.includes('\n') && h.startsWith(text)) return take(h);
  const lower = text.toLowerCase();
  if (lower.length === text.length) {
    for (const h of history) if (h.length > text.length && !h.includes('\n') && h.slice(0, text.length).toLowerCase() === lower) return take(h);
  }
  return null;
};

export type GhostContext = {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  /** an IME is composing text (the text is not final yet) */
  composing: boolean;
  focused: boolean;
  /** a command is running: what is typed goes to the program, not to a new command */
  busy: boolean;
  /** the owner is walking through the history with ↑ */
  browsing: boolean;
};

/** Whether a ghost may be shown at all: single line, caret at the very end, nothing selected, no IME, focused, not running. */
export const ghostAllowed = (c: GhostContext): boolean =>
  c.focused && !c.composing && !c.busy && !c.browsing && c.value.length > 0 && !c.value.includes('\n') &&
  c.selectionStart === c.selectionEnd && c.selectionStart === c.value.length;

/** The ghost for this state: null when not allowed or nothing to suggest. */
export const ghostFor = (c: GhostContext, history: readonly string[]): Suggestion | null => (ghostAllowed(c) ? suggestFor(c.value, history) : null);

export type KeyLike = { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean };
/** → and Tab, with no modifier at all, are the keys that accept a visible ghost. */
export const isAcceptKey = (e: KeyLike): boolean => (e.key === 'ArrowRight' || e.key === 'Tab') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey;

/**
 * What Tab does. A visible ghost has priority (and only then); otherwise Tab is left to whatever comes next. That "next" is
 * the extension point: path/command completion plugs in where the panel handles 'pass' (today it only keeps the
 * focus in the editor).
 */
export const resolveTab = (ghost: Suggestion | null): 'accept-ghost' | 'pass' => (ghost ? 'accept-ghost' : 'pass');
/** → accepts a ghost; with none it is a normal cursor key (it never reaches completion). */
export const resolveRight = (ghost: Suggestion | null): 'accept-ghost' | 'native' => (ghost ? 'accept-ghost' : 'native');
