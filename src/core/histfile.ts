// Reading the shell's own history file ($HISTFILE) for Ctrl-R. Pure (bytes in, commands out); the service does the file reading.
// Read only: nothing is ever written, copied to the saved state, or logged.
//
//   zsh, extended_history   ": 1700000000:0;git status"        (a command with several lines has "\" before each newline)
//   zsh, plain              "git status"                        (same continuation rule)
//   bash                    "git status"   (+ "#1700000000" timestamp lines when HISTTIMEFORMAT is set: skipped)
//
// zsh "metafies" its history file: a byte that is special to it (0x83..0x9f and a few more, which includes bytes inside UTF-8
// letters) is written as 0x83 followed by the byte XOR 32. That is undone before the text is decoded.

import { HISTORY_ENTRY_MAX, HISTORY_MAX } from './suggest.ts';

/** Only the end of a big file is read: that is where the recent commands are. */
export const HISTFILE_TAIL_BYTES = 2 * 1024 * 1024;

export const unmetafy = (bytes: Uint8Array): Uint8Array => {
  const out = new Uint8Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b === 0x83 && i + 1 < bytes.length) out[n++] = bytes[++i]! ^ 32;
    else out[n++] = b;
  }
  return out.subarray(0, n);
};

const EXTENDED = /^: \d+:\d+;/;

export type HistfileResult = { entries: string[]; truncated: boolean };

/**
 * Commands, newest first, without duplicates, at most HISTORY_MAX, none longer than HISTORY_ENTRY_MAX.
 * `partial`: the bytes are the end of a bigger file, so the first line may be cut in the middle and is dropped.
 */
export const parseHistfile = (bytes: Uint8Array, shell: 'zsh' | 'bash', partial = false): HistfileResult => {
  const raw = shell === 'zsh' ? unmetafy(bytes) : bytes;
  let text = new TextDecoder('utf-8', { fatal: false }).decode(raw); // a cut or broken byte becomes U+FFFD, never an error
  if (partial) { const nl = text.indexOf('\n'); text = nl < 0 ? '' : text.slice(nl + 1); }
  const lines = text.split('\n');
  const commands: string[] = []; // oldest first
  let cur: string | null = null;
  const flush = () => { if (cur !== null) { commands.push(cur); cur = null; } };
  for (const line0 of lines) {
    const line = line0.endsWith('\r') ? line0.slice(0, -1) : line0;
    if (shell === 'bash') {
      if (/^#\d{9,}$/.test(line)) continue; // HISTTIMEFORMAT timestamp
      if (line.trim()) commands.push(line);
      continue;
    }
    // zsh: a line that does not start a new entry continues the previous one (when that one ended with a backslash)
    if (cur !== null && cur.endsWith('\\') ) { cur = `${cur.slice(0, -1)}\n${line}`; continue; }
    flush();
    cur = EXTENDED.test(line) ? line.replace(EXTENDED, '') : line;
  }
  flush();
  const seen = new Set<string>();
  const entries: string[] = [];
  let truncated = false;
  for (let i = commands.length - 1; i >= 0; i--) {
    const c = commands[i]!.replace(/\s+$/, '');
    if (!c || c.length > HISTORY_ENTRY_MAX || seen.has(c)) continue;
    seen.add(c);
    entries.push(c);
    if (entries.length >= HISTORY_MAX) { truncated = i > 0; break; }
  }
  return { entries, truncated };
};
