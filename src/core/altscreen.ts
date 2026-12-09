// Full-screen programs: vim, less, htop, claude… switch to the "alternate screen" with ESC[?1049h (or 1047 / 47) and back with ESC[?1049l.
// Between the two the service does not make text lines of the output: it keeps the RAW bytes (what the program wrote, escapes and all, minus OSC
// sequences) in a bounded buffer, and the panel feeds them to an xterm.js terminal. Pure: nothing here touches a pty, a file or the network.

/** The modes that mean "the alternate screen": 47, 1047, 1049. */
const isAltMode = (p: number) => p === 47 || p === 1047 || p === 1049;

/**
 * What a COMPLETE CSI sequence (`ESC [ ... final`) does about the alternate screen: 'enter', 'leave', or null for anything else.
 * Private-mode sequences only (`ESC [ ?`), the final byte h (set) or l (reset), and any of the parameters may be an alternate-screen mode, so
 * `ESC[?25;1049h` (hide the cursor AND enter) counts. Several alternate-screen parameters at once are one switch. Not `ESC[1049h` (no `?`).
 */
export const altSwitch = (seq: string): 'enter' | 'leave' | null => {
  const n = seq.length;
  if (n < 5 || seq.charCodeAt(0) !== 0x1b || seq.charCodeAt(1) !== 0x5b || seq.charCodeAt(2) !== 0x3f) return null;
  const fin = seq.charCodeAt(n - 1);
  if (fin !== 0x68 && fin !== 0x6c) return null;
  let value = 0;
  let digits = 0;
  let hit = false;
  for (let i = 3; i < n - 1; i++) {
    const c = seq.charCodeAt(i);
    if (c >= 0x30 && c <= 0x39) { if (digits < 6) value = value * 10 + (c - 0x30); digits++; continue; }
    if (c !== 0x3b) return null; // an intermediate byte or anything else: not a plain private-mode sequence
    if (digits > 0 && isAltMode(value)) hit = true;
    value = 0; digits = 0;
  }
  if (digits > 0 && isAltMode(value)) hit = true;
  return hit ? (fin === 0x68 ? 'enter' : 'leave') : null;
};

/** The bytes the panel's terminal is given again when its history starts after the real beginning (it enters the alternate screen first). */
export const ENTER_ALT = '\x1b[?1049h';

/** At most this many characters of a full-screen program's output are kept per session (the newest). 8 sessions => 20 MB at the very worst (the buffer is cut back when it passes the cap by a quarter). */
export const RAW_CAP = 2_000_000;
/** The most one /raw answer carries. */
export const RAW_PAGE = 400_000;

// Where a cut may start so that what is kept is a whole screen draw rather than the middle of one: right after a clear or a cursor-home.
const RESET_POINTS = ['\x1b[H', '\x1b[2J', '\x1b[3J', '\x1b[1;1H', '\x1bc'];

/**
 * The index where the kept part of `text` should begin when it is cut to about `keep` characters: the first screen-reset point at or after the
 * natural cut (within the next quarter of `keep`), else the next ESC (so no escape sequence is cut in the middle), else the cut itself; never
 * inside a surrogate pair.
 */
export const cutPoint = (text: string, keep: number): number => {
  let cut = Math.max(0, text.length - keep);
  if (cut === 0) return 0;
  const lookahead = Math.min(text.length, cut + Math.floor(keep / 4));
  let best = -1;
  for (const r of RESET_POINTS) {
    const at = text.indexOf(r, cut);
    if (at !== -1 && at < lookahead && (best === -1 || at < best)) best = at;
  }
  if (best !== -1) return best;
  const esc = text.indexOf('\x1b', cut);
  if (esc !== -1 && esc - cut <= 4096) return esc;
  const c = text.charCodeAt(cut);
  if (c >= 0xdc00 && c <= 0xdfff) cut++;
  return cut;
};

export type RawSlice = {
  /** where `data` starts (absolute: counted from the first character ever kept) */
  from: number;
  data: string;
  /** the next character the caller has not seen: ask for it next time */
  next: number;
  /** the total so far */
  total: number;
  /** the caller asked for a part that was already dropped: it must start over (clear its terminal, enter the alternate screen, write `data`) */
  reset: boolean;
  /** `data` is not all there is after `from` */
  more: boolean;
};

/**
 * A bounded buffer of raw output with ABSOLUTE offsets, so a reader that holds an offset can ask for "what came after". Appending is cheap; when it grows past
 * the cap by a quarter it is cut back to the cap at a point chosen by cutPoint(). Never grows without bound.
 */
export const createRawBuffer = (cap = RAW_CAP) => {
  let text = '';
  let start = 0; // absolute offset of text[0]
  const slack = Math.floor(cap / 4);
  return {
    append: (s: string) => {
      if (!s) return;
      text += s;
      if (text.length > cap + slack) {
        const at = cutPoint(text, cap);
        text = text.slice(at);
        start += at;
      }
    },
    total: () => start + text.length,
    start: () => start,
    length: () => text.length,
    /** What came after absolute offset `from`, at most `max` characters of it. */
    read: (from: number, max = RAW_PAGE): RawSlice => {
      const total = start + text.length;
      const f = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
      const reset = f < start;
      const begin = Math.max(f, start);
      let end = Math.min(total, begin + max);
      if (end < total && end > begin) { const c = text.charCodeAt(end - start - 1); if (c >= 0xd800 && c <= 0xdbff) end--; } // never between two halves of a pair
      return { from: begin, data: text.slice(begin - start, end - start), next: end, total, reset, more: end < total };
    },
  };
};
export type RawBuffer = ReturnType<typeof createRawBuffer>;

/** Splits typed / pasted text into pieces of at most `max` characters, never between the two halves of a surrogate pair (what the panel sends to /input, in order). */
export const pieces = (text: string, max = 16_384): string[] => {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + max);
    if (end < text.length) { const c = text.charCodeAt(end - 1); if (c >= 0xd800 && c <= 0xdbff) end--; }
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
};

// ---- one visit to the alternate screen ----------------------------------------------------------------------------------------------------

/**
 * One entry into the alternate screen. `gen` is unique per entry (a program that leaves and comes back between two reads of the panel, `less` -> `v` -> vim, starts a NEW
 * buffer whose offsets begin at 0 again: a reader holding an offset of the old one must start over, and `gen` is how it finds out). `seen` is how far readers have
 * already been served: what is before it was already shown to (and answered by) a terminal, so a terminal that appears later is replaying it.
 */
export type AltScreen = { gen: number; buf: RawBuffer; seen: number };
export const startAlt = (gen: number, cap = RAW_CAP): AltScreen => ({ gen, buf: createRawBuffer(cap), seen: 0 });

export type AltRead = RawSlice & {
  gen: number;
  /** how far readers had been served BEFORE this answer (a terminal's first answer: everything below it is a replay) */
  seen: number;
};

/**
 * What a reader gets: the bytes after `from`, from the entry `gen` (null = the reader does not know one yet). A reader of another entry, or one that is ahead of
 * what exists (`from` > total: it read a longer, older stream), is sent back to the start with `reset: true`.
 */
export const readAlt = (a: AltScreen, from: number, gen: number | null, max?: number): AltRead => {
  const total = a.buf.total();
  const stale = (gen !== null && gen !== a.gen) || from > total;
  const slice = a.buf.read(stale ? 0 : from, max);
  if (stale) slice.reset = true;
  const before = a.seen;
  if (slice.next > a.seen) a.seen = slice.next;
  return { ...slice, gen: a.gen, seen: before };
};
