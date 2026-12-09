// Builds the text that "Send to chat" / "Explain error" put into OpenChamber's chat field (host.compose). Pure: it takes
// the stored output text (never the DOM, so a folded block or one longer than the 2000 lines on screen works the same),
// removes terminal escapes, keeps the END of the output within limits, and picks a code fence that cannot be broken by the
// output itself. Nothing here sends anything.
//
// INVARIANT (tested with fixed cases and a seeded fuzz): whatever the input, the text is 1..COMPOSE_MAX_CHARS characters
// after trim, it never depends on the host cutting it (the SDK would silently `slice(0, 16000)` and lose the closing fence),
// it starts with the prompt (explain) or the opening fence, and it ends with the closing fence (plain) or the footer
// (explain). How: every variable part has its own small cap (command, folder, backtick runs), so the fixed parts always
// leave most of the 16 000 characters to the output. Every cut by index goes through safeHead/safeTail (core/text.ts), so
// no emoji is ever split into a lone half; a half that was already in the input becomes U+FFFD.
// Note: a command with 8 or more backticks in a row gets a zero-width space (U+200B) every 7 in the chat text, so copying
// such a command back out of the chat brings the invisible character along (rare, accepted).

import { cleanLine } from './collapse.ts';
import { safeHead, safeTail, wellFormed } from './text.ts';

/** The host takes at most 16 000 characters of compose text (after trim); the whole message, prompt and fences included, fits. */
export const COMPOSE_MAX_CHARS = 16_000;
export const MAX_LINES = 200;
export const CMD_MAX_CHARS = 2_000;
export const CWD_MAX_CHARS = 200;
/** The ready-made prompt of "Explain error". */
export const EXPLAIN_PROMPT = 'Explain this error and suggest a fix.';
/** Backtick runs longer than this are broken up inside the message (see breakTicks), so the fence is at most MAX_TICK_RUN + 1. */
export const MAX_TICK_RUN = 7;
export const ZWSP = '\u200b';

export type ComposeInput = {
  cmd: string;
  output: string;
  exit: number | null;
  /** The folder, already shortened for reading (e.g. `~/code/x`); shown only in the "explain" message (cut if very long). */
  cwd?: string;
  /** "Explain error": the ready-made prompt goes first, and the exit code after the block. */
  explain?: boolean;
};
export type ComposeResult = {
  text: string;
  /** Lines of the output that did not fit (counted from the start). */
  omittedLines: number;
  /** The last line alone was longer than the room left, so its beginning was cut. */
  cutLine: boolean;
  shownLines: number;
  totalLines: number;
};

/** SIGINT (Ctrl-C) ends a command with 130: the user asked for it, so there is no error to explain. */
export const INTERRUPTED_EXIT = 130;
/**
 * "Explain error" is offered only for a finished command whose exit code is not 0 and not 130. So: 1, 2, 127... yes; signals
 * other than Ctrl-C (137 = SIGKILL, 143 = SIGTERM) yes, they are not told apart; and the 130 the SERVICE reports when the
 * shell is restarted while a command was running also gets no button (it cannot be told from a real Ctrl-C).
 */
export const canExplain = (m: { state: string; exit: number | null; interrupted?: boolean }): boolean =>
  m.state === 'done' && !m.interrupted && m.exit !== null && m.exit !== 0 && m.exit !== INTERRUPTED_EXIT;

// An escape sequence cut off at the very end of the output (the program was interrupted in the middle of it).
const CUT_ESCAPE_AT_END = /\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b]*|[()][^\x1b]?)?$/;

/**
 * Removes terminal escapes (colors, cursor moves, OSC links, a sequence cut off at the end), resolves `\r` progress bars to
 * the last state of the line, drops trailing blanks; returns the lines. Backspace and other control characters are simply
 * removed (not applied: "ab\b\bcd" gives "abcd").
 */
export const cleanOutput = (text: string): string[] => {
  let t = text;
  for (let i = 0; i < 3 && CUT_ESCAPE_AT_END.test(t); i++) t = t.replace(CUT_ESCAPE_AT_END, '');
  const lines = wellFormed(t).split('\n').map((l) => cleanLine(l).replace(/\s+$/, ''));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
};

/**
 * Backtick runs longer than MAX_TICK_RUN get a zero-width space (U+200B) every MAX_TICK_RUN backticks. Invisible when the chat
 * draws it, and it means no run inside the message is longer than 7, so a fence of at most 8 can always close the block.
 */
export const breakTicks = (s: string): string => s.replace(/`{8,}/g, (run) => run.match(/`{1,7}/g)!.join(ZWSP));

/** A fence longer than any run of backticks inside (at most MAX_TICK_RUN + 1 once breakTicks has been applied), at least 3. */
export const fenceFor = (content: string): string => {
  let run = 0;
  for (const m of content.matchAll(/`+/g)) run = Math.max(run, m[0].length);
  return '`'.repeat(Math.max(3, run + 1));
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const notice = (omitted: number, cutLine: boolean) => {
  const parts: string[] = [];
  if (omitted > 0) parts.push(`${omitted} ${plural(omitted, 'line omitted', 'lines omitted')}`);
  if (cutLine) parts.push('the start of the last line was cut');
  return parts.length ? `… ${parts.join('; ')}` : '';
};
const keepEnd = (s: string, max: number) => (s.length > max ? `…${safeTail(s, max - 1)}` : s);

export const buildChatMessage = (input: ComposeInput): ComposeResult => {
  const cmdOne = wellFormed(input.cmd).replace(/\r\n/g, '\n').replace(/\s+$/, '');
  const cmdCut = cmdOne.length > CMD_MAX_CHARS ? `${safeHead(cmdOne, CMD_MAX_CHARS)} …(command cut)` : cmdOne;
  const all = cleanOutput(input.output).map(breakTicks);
  const total = all.length;
  const firstAllowed = Math.max(0, total - MAX_LINES);
  const cwd = keepEnd(breakTicks(cleanLine(wellFormed(input.cwd ?? '')).trim()), CWD_MAX_CHARS).trim();
  // null = unknown (no footer); a number that is not a real exit code (NaN) still gets a footer, saying so.
  const exitText = input.exit === null ? '' : Number.isFinite(input.exit) ? String(Math.trunc(input.exit)) : 'unknown';
  const meta = input.explain && exitText ? `Exit code: ${exitText}${cwd ? ` · folder: ${cwd}` : ''}` : '';

  // Everything but the lines of output is bounded: prompt (41), fences (<= 8 + 8), command (<= ~2300 once broken), notice
  // (<= ~100) and footer (<= ~270), so well under 3000 characters; the output gets the rest of the 16 000.
  const head = `$ ${breakTicks(cmdCut)}`;
  const fence = fenceFor(`${head}\n${all.slice(firstAllowed).join('\n')}`);
  const assemble = (note: string, body: readonly string[]) => {
    const block = `${fence}sh\n${[head, ...(note ? [note] : []), ...body].join('\n')}\n${fence}`;
    return input.explain ? `${EXPLAIN_PROMPT}\n\n${block}${meta ? `\n\n${meta}` : ''}` : block;
  };

  const budget = COMPOSE_MAX_CHARS - assemble(notice(total, true), []).length; // always >= 13 000: see above
  let start = total;
  let used = 0;
  for (let i = total - 1; i >= firstAllowed; i--) {
    const need = all[i]!.length + 1;
    if (used + need > budget) break;
    used += need;
    start = i;
  }
  let body = all.slice(start);
  let cutLine = false;
  if (total > 0 && start === total && firstAllowed < total) { // not even the last line fits: keep its END
    const keep = Math.max(0, budget - 2);
    body = [`…${safeTail(all[total - 1]!, keep)}`];
    start = total - 1;
    cutLine = true;
  }
  let text = assemble(notice(start, cutLine), body);
  // Safety net (the arithmetic above already guarantees it): never hand the host more than it accepts.
  while (text.length > COMPOSE_MAX_CHARS && body.length > 1) { body = body.slice(1); start++; text = assemble(notice(start, cutLine), body); }
  if (text.length > COMPOSE_MAX_CHARS) { body = []; start = total; text = assemble(notice(start, cutLine), body); }
  return { text, omittedLines: start, cutLine, shownLines: body.length, totalLines: total };
};
