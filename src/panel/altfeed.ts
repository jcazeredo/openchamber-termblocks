// What reaches an xterm.js terminal from /raw, and which of the terminal's answers may go back to the program. No DOM here: it only needs
// something that can `write`, so it is tested in Node with the headless xterm.
//
// The problem it solves: xterm.js ANSWERS the queries a program writes (device attributes `ESC[c`, cursor position `ESC[6n`, mode reports, focus…) by emitting
// them as typed input. When a panel is opened or reloaded in the middle of a program, the stream is REPLAYED into a fresh terminal; the program asked those
// questions long ago and a terminal already answered them, so answering again would put stray characters in the program's input (vim with `x:wq` lost the `x`).
// So while data the service says was already served (`seen`) is being written, whatever the terminal says is DROPPED; data that is new is answered as usual
// (vim's start-up queries, a live redraw). A reset (the old part was dropped, or the program left and came back: a new `gen`) is a replay too.

import { ENTER_ALT } from '../core/altscreen.ts';

/** The part of a /raw answer the feed needs. */
export type FeedAnswer = { active: boolean; gen: number; seen: number; from: number; next: number; total: number; data: string; reset: boolean };
/** What it needs from the terminal (xterm.js's Terminal has it). */
export type TermLike = { write: (data: string, callback?: () => void) => void };
/** Full reset (RIS): back to the normal screen with default modes. */
const RIS = '\x1bc';

/**
 * Cuts the data at absolute offset `boundary`: what is below it is a replay (`quiet`), what is above is live. `from` is where `data` starts (absolute). Never empty pieces,
 * never a split inside a surrogate pair.
 */
export const splitReplay = (from: number, data: string, boundary: number): { text: string; quiet: boolean }[] => {
  if (!data) return [];
  const n = data.length;
  if (boundary <= from) return [{ text: data, quiet: false }];
  if (boundary >= from + n) return [{ text: data, quiet: true }];
  let cut = boundary - from;
  const c = data.charCodeAt(cut - 1);
  if (c >= 0xd800 && c <= 0xdbff) cut++; // the pair belongs to the replay part
  return [{ text: data.slice(0, cut), quiet: true }, ...(cut < n ? [{ text: data.slice(cut), quiet: false }] : [])];
};

/**
 * True for what xterm.js sends BY ITSELF in answer to a program's query (never for a key, a paste, IME text or a mouse report): device attributes (`ESC[?1;2c`, `ESC[>0;276;0c`),
 * cursor position (`ESC[12;5R`, `ESC[?12;5R`), status (`ESC[0n`), mode reports (`ESC[?2004;1$y`), window reports (`ESC[8;24;80t`), focus (`ESC[I`, `ESC[O`) and the string replies
 * (DCS `ESC P…ST`, OSC `ESC ]…`). One known look-alike: Shift+F3 is `ESC[1;2R`, so that key is lost if it is pressed in the few milliseconds of a replay.
 */
export const isAutoReply = (data: string): boolean =>
  /^\x1b\[[?>=]?[\d;:]*[cRnt]$/.test(data) || /^\x1b\[[?]?[\d;:]*\$y$/.test(data) || data === '\x1b[I' || data === '\x1b[O' || /^\x1b[P\]][\s\S]*(?:\x1b\\|\x07)$/.test(data);

export const createFeed = (term: TermLike, onNewScreen?: () => void) => {
  let gen: number | null = null;
  let boundary = 0; // absolute offset: what is below is a replay
  let quiet = 0; // pieces of replay still being written (their callbacks have not run)
  const writeQuiet = (text: string) => { quiet++; term.write(text, () => { quiet--; }); };
  return {
    /** True while a replay is being written: the terminal's AUTOMATIC answers (isAutoReply) must not be sent then; a key, a paste or IME text always may. */
    accepting: () => quiet === 0,
    /** The entry the terminal shows (what to send back as `gen`), or null before the first answer. */
    gen: () => gen,
    /** Writes what an answer carries and returns the offset to ask for next. */
    apply: (r: FeedAnswer): number => {
      const first = gen === null;
      const newGen = !first && r.gen !== gen;
      if (first) boundary = r.seen; // a terminal that appears while a program is already on the screen: everything already served is a replay
      if (newGen) boundary = r.seen; // the program left and came back: a new screen (normally nothing served yet)
      if (r.reset && !first && !newGen) boundary = r.total; // the part the terminal wanted was dropped: all that is kept now is a replay
      gen = r.gen;
      if (r.reset || newGen || first) onNewScreen?.(); // (a new screen: the terminal says its size again, the pty may have another one, see altterm.ts)
      if (r.reset || newGen) {
        writeQuiet(RIS); // (in the write queue, so it comes AFTER whatever was written before it; `term.reset()` would run at once and old data still queued would land on the new screen)
        if (r.from > 0) writeQuiet(ENTER_ALT); // history that starts after the real beginning: be inside the alternate screen first
      }
      for (const p of splitReplay(r.from, r.data, boundary)) { if (p.quiet) writeQuiet(p.text); else term.write(p.text); }
      return r.next;
    },
  };
};
