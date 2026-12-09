// "Copy as Markdown": the command and its output as one fenced code block (language `sh`), ready to paste into an issue, a chat or a doc.
// Pure. Works from the text the panel already keeps for the block (not from what is on screen), so it is the same for a folded block and
// for an output of any length. The content is not changed: the fence is simply longer than any run of backticks inside, so the block can never
// be closed early. The one exception is a run of 199 or more backticks (a line of 200 000 of them would otherwise ask for a fence of 200 001
// and blow the clipboard limit): such a run gets a zero-width space (U+200B) every 198 backticks, as the chat message does, which keeps the
// fence at most 199. The result is ALWAYS within `maxChars`: the content is cut to the budget first (the fence, the notice and the command
// are reserved), and the fence is worked out only for what is left.

import { cleanOutput, fenceFor, ZWSP } from './compose.ts';
import { safeHead, safeTail, wellFormed } from './text.ts';

export const MARKDOWN_CMD_MAX = 10_000; // a command longer than this is cut (it would only crowd out the output)

export type MarkdownInput = {
  cmd: string;
  /** the block's output as plain text (the panel's AnsiView.text()); escape sequences that remain are removed */
  output: string;
  /** the most the clipboard can take (the host accepts 32 000); the oldest lines of the output are left out to fit, never the fence */
  maxChars?: number;
};
export type MarkdownResult = { text: string; omittedLines: number; cutLine: boolean; totalLines: number; cmdCut: boolean };

export const MAX_RUN = 198; // longest run of backticks left alone; the fence is then at most MAX_RUN + 1
const MAX_FENCE = MAX_RUN + 1;
const LONG_RUN = '`'.repeat(MAX_RUN + 1);
const breakRuns = (s: string): string => (s.includes(LONG_RUN) ? s.replace(/`{199,}/g, (run) => run.match(/`{1,198}/g)!.join(ZWSP)) : s);

export const buildMarkdown = (input: MarkdownInput): MarkdownResult => {
  const max = Math.max(1000, input.maxChars ?? Number.POSITIVE_INFINITY);
  let cmd = wellFormed(input.cmd).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const cmdMax = Math.min(MARKDOWN_CMD_MAX, Math.floor(max / 2)); // a command never takes more than half of what the clipboard can hold
  const cmdCut = cmd.length > cmdMax;
  if (cmdCut) cmd = `${safeHead(cmd, cmdMax)} …(command cut)`;
  const head = breakRuns(`$ ${cmd}`);
  const lines = cleanOutput(input.output).map(breakRuns);
  const total = lines.length;
  const note = (omitted: number) => (omitted > 0 ? `… ${omitted} ${omitted === 1 ? 'line omitted' : 'lines omitted'} (clipboard limit)` : '');
  // The fence is worked out from what is really inside, so it is as short as it can be.
  const assemble = (n: string, body: readonly string[]) => {
    const inner = [head, ...(n ? [n] : []), ...body].join('\n');
    const fence = fenceFor(inner);
    return `${fence}sh\n${inner}\n${fence}`;
  };

  const whole = assemble('', lines);
  if (whole.length <= max) return { text: whole, omittedLines: 0, cutLine: false, totalLines: total, cmdCut };

  // Too big: cut the content to what is left after the largest fence there can be (2 x MAX_FENCE), "sh", the line breaks, the command and the notice.
  const reserve = 2 * MAX_FENCE + 'sh\n'.length + 2 + head.length + 1 + note(total).length + 1;
  const budget = max - reserve;
  let start = total;
  let used = 0;
  for (let i = total - 1; i >= 0; i--) {
    const need = lines[i]!.length + 1;
    if (used + need > budget) break;
    used += need;
    start = i;
  }
  let body = lines.slice(start);
  let cutLine = false;
  if (total > 0 && start === total) { // not even the last line fits: keep its END (never half of a surrogate pair)
    body = [`…${safeTail(lines[total - 1]!, Math.max(0, budget - 2))}`];
    start = total - 1;
    cutLine = true;
  }
  let text = assemble(note(start), body);
  // Safety nets (the arithmetic above already guarantees it): never more than the limit.
  while (text.length > max && body.length > 1) { body = body.slice(1); start++; text = assemble(note(start), body); }
  if (text.length > max) { body = []; start = total; text = assemble(note(start), body); } // (a command near the limit and nothing else fits)
  return { text, omittedLines: start, cutLine, totalLines: total, cmdCut };
};
