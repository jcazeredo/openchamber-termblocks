// Turns the raw bytes of the pty into events a block UI can use.
//
// Input: text chunks (already utf-8 decoded). Output, through the handlers:
//   output(text)   plain text + SGR/cursor escapes, free of OSC and alt-screen switches
//   cmdStart()     OSC 133;C  (a command starts running)
//   cmdEnd(code,cwd) OSC 133;D;<code>;<cwd>  (the shell is ready again)
//   fullscreen(on) the program switched to / from the alternate screen (vim, less, htop). The switch itself comes right after / before raw()
//   raw(text)      while in the alternate screen: what the program writes, as it is (escapes kept; OSC sequences never), for a terminal emulator
//   snapshot(b64)  OSC 133;X;<base64>  (what Tab completion may offer: see service/shell/init.*). Never shown, never part of a block.
// An escape sequence split across two chunks is held back until it is complete.

import { altSwitch } from '../core/altscreen.ts';
import { parseReportedCwd } from '../core/cwd.ts';

export type StreamHandlers = {
  output: (text: string) => void;
  cmdStart: () => void;
  cmdEnd: (code: number, cwd: string) => void;
  fullscreen: (on: boolean) => void;
  raw?: (text: string) => void;
  snapshot?: (base64: string) => void;
};

const MAX_HELD = 4096; // an OSC longer than this without its end is abandoned (see below), unless it is one of the kinds below
const SNAPSHOT_PREFIX = '\x1b]133;X;';
const MAX_SNAPSHOT = 200_000; // the shell caps its snapshot at 120 000 chars (160 000 in base64); longer than this is junk
// Kinds that a program really sends long and that must never show up as text: the clipboard (OSC 52, base64) and hyperlinks (OSC 8,
// a URL). They get a bigger limit; past it the OSC is abandoned like any other (what was held is then shown as text).
const OSC52_PREFIX = '\x1b]52;';
const MAX_OSC52 = 262_144;
const OSC8_PREFIX = '\x1b]8;';
const MAX_OSC8 = 16_384;
// The `133;D` marker carries the folder, which the hooks percent-encode (3 characters per byte at worst): a folder of PATH_MAX = 4096 bytes
// is up to 3 * 4096 = 12288 characters, plus `133;D;<exit>;` and the ESC ]. Only D gets this; 133;A/B/C and the rest stay at 4096.
const MARKER_D_PREFIX = '\x1b]133;D';
const MAX_MARKER_D = 16_384;
const oscLimit = (s: string, esc: number): number => {
  const c = s.charCodeAt(esc + 2); // the first character of the kind: '1' (133;X, 133;D), '5' (52), '8' (8): one test before any prefix comparison
  if (c === 0x31) return s.startsWith(SNAPSHOT_PREFIX, esc) ? MAX_SNAPSHOT : s.startsWith(MARKER_D_PREFIX, esc) ? MAX_MARKER_D : MAX_HELD;
  if (c === 0x35) return s.startsWith(OSC52_PREFIX, esc) ? MAX_OSC52 : MAX_HELD;
  if (c === 0x38) return s.startsWith(OSC8_PREFIX, esc) ? MAX_OSC8 : MAX_HELD;
  return MAX_HELD;
};
// BEL and ST end an OSC; a line break, CR, CAN, SUB or any ESC (maybe the start of ST) end or break it: a piece with none of them only adds text.
const BREAKS_OSC = /[\x07\x1b\n\r\x18\x1a]/;

export const createStreamParser = (h: StreamHandlers) => {
  let held = '';
  // An OSC still arriving, whose next piece holds nothing that can end or break it, is only appended to a list (no copy of what is held,
  // no re-scan): a long OSC delivered a byte at a time stays linear. `heldLimit` is 0 when `held` is not such an OSC.
  let heldParts: string[] | null = null;
  let heldLen = 0;
  let heldLimit = 0;
  let heldScan = 0; // when `held` is an OSC still arriving: how much of it is already known to hold no terminator (so a long one is not rescanned)
  let inFullscreen = false;

  return (chunk: string) => {
    if (heldLimit > 0 && held !== '') {
      if (heldLen + chunk.length <= heldLimit && !BREAKS_OSC.test(chunk)) { (heldParts ??= [held]).push(chunk); heldLen += chunk.length; return; }
      if (heldParts) { held = heldParts.join(''); heldParts = null; }
    }
    heldLimit = 0;
    const s = held + chunk;
    const resume = heldScan;
    held = '';
    heldScan = 0;
    let i = 0;
    let plain = '';
    const flush = () => {
      if (plain) { if (inFullscreen) h.raw?.(plain); else h.output(plain); }
      plain = '';
    };

    while (i < s.length) {
      const esc = s.indexOf('\x1b', i);
      if (esc === -1) { plain += s.slice(i); break; }
      plain += s.slice(i, esc);
      i = esc;
      if (esc + 1 >= s.length) { held = s.slice(esc); break; }
      const kind = s[esc + 1];

      if (kind === ']') { // OSC: ends with BEL or ESC \ (ST)
        // An OSC that is never terminated must not swallow what comes after it (a program that prints a cut-off title or
        // hyperlink, `cat` of a truncated file): it is ABANDONED, and what was held goes on as ordinary text, when
        //   - an ESC arrives that is not the start of ST (so a real `ESC ] 133;D` after it is still seen),
        //   - a line break or CAN/SUB arrives (a title or a marker never contains one), or
        //   - it grows past the limit for its kind (4096 characters; OSC 52 clipboard 262144, OSC 8 hyperlink 16384, the shell's own `133;X` 200000).
        const limit = oscLimit(s, esc);
        const stop = Math.min(s.length, esc + 2 + limit + 1);
        let end = -1; // where the body ends (BEL or the ESC of ST)
        let termLen = 0;
        let abort = -1; // where the OSC was found to be broken
        let waiting = false; // it ends with an ESC that may be the start of ST: the next chunk decides
        let j = esc === 0 && resume > 2 && resume <= s.length ? resume : esc + 2;
        for (; j < stop; j++) {
          const c = s.charCodeAt(j);
          if (c === 0x07) { end = j; termLen = 1; break; }
          if (c === 0x1b) {
            if (j + 1 >= s.length) { waiting = true; break; } // maybe the start of ESC \: wait for the next chunk
            if (s[j + 1] === '\\') { end = j; termLen = 2; break; }
            abort = j; break;
          }
          if (c === 0x0a || c === 0x0d || c === 0x18 || c === 0x1a) { abort = j; break; }
        }
        if (end === -1) {
          if (abort === -1 && (waiting || j >= s.length) && s.length - esc <= limit) { held = s.slice(esc); heldScan = j - esc; heldLen = held.length; heldLimit = waiting ? 0 : limit; break; } // still arriving
          // abandoned (broken, or too long): the introducer goes, the rest is text, parsing goes on from where it broke
          const upTo = abort === -1 ? Math.min(s.length, stop) : abort;
          plain += s.slice(esc + 2, upTo);
          i = upTo;
          continue;
        }
        flush();
        const body = s.slice(esc + 2, end);
        // In the alternate screen only the END marker counts: the shell prints D when the program is gone (even one that died without leaving the
        // alternate screen), and that always takes the block back to normal. C (a new command) and X (the shell's snapshot) are ignored there, so a
        // program's screen cannot start or rename anything; every other OSC (title, hyperlinks, clipboard) is dropped, as everywhere.
        if (body === '133;C') { if (!inFullscreen) h.cmdStart(); }
        else if (body.startsWith('133;X;')) { if (!inFullscreen && body.length <= MAX_SNAPSHOT) h.snapshot?.(body.slice(6)); }
        else if (body.startsWith('133;D')) {
          if (inFullscreen) { inFullscreen = false; h.fullscreen(false); }
          const [, , code, ...cwd] = body.split(';');
          h.cmdEnd(Number.parseInt(code ?? '', 10) || 0, parseReportedCwd(cwd.join(';')) ?? ''); // the hooks percent-encode it (core/cwd.ts); '' = not usable
        } // any other OSC (window title, hyperlinks, ...) is dropped
        i = end + termLen;
        continue;
      }

      if (kind === '[') { // CSI
        // Parameter and intermediate bytes (0x20-0x3F), then ONE final byte (0x40-0x7E). Anything else in between (an ESC, a line
        // break, a byte outside ASCII) means this is not a real CSI: `ESC [` is kept as text and parsing goes on right after it, so
        // a marker that follows is still seen.
        let k = esc + 2;
        while (k < s.length && k - esc <= 64) { const c = s.charCodeAt(k); if (c < 0x20 || c > 0x3f) break; k++; }
        const fin = k < s.length ? s.charCodeAt(k) : -1;
        if (fin === -1 && k - esc <= 64) { held = s.slice(esc); break; } // still arriving
        if (fin < 0x40 || fin > 0x7e) { plain += s.slice(esc, esc + 2); i = esc + 2; continue; }
        const seqEnd = k + 1;
        const seq = s.slice(esc, seqEnd);
        const alt = seq.charCodeAt(2) === 0x3f ? altSwitch(seq) : null; // (only `ESC [ ?` ... h / l can switch: the test is a character, not a pattern)
        if (alt) {
          flush();
          if (alt === 'enter') {
            if (!inFullscreen) { inFullscreen = true; h.fullscreen(true); }
            h.raw?.(seq); // the terminal gets it too (a second one while already there is harmless)
          } else if (inFullscreen) {
            h.raw?.(seq);
            inFullscreen = false;
            h.fullscreen(false);
          } // a "leave" when not in the alternate screen: dropped, as before
        } else plain += seq;
        i = seqEnd;
        continue;
      }

      // ESC ( B and friends: keep it whole, the view strips it.
      if ((kind === '(' || kind === ')') && esc + 2 >= s.length) { held = s.slice(esc); break; }
      if (kind === '\x1b') { plain += '\x1b'; i = esc + 1; continue; } // ESC ESC ]: the second one may start a marker
      plain += s.slice(esc, esc + 2);
      i = esc + 2;
    }
    flush();
  };
};
