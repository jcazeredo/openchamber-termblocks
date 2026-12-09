// Tab completion, the pure part (no files, no processes): find the word under the caret in a command line, escape names the way the
// shell wants them, build candidate lists from directory entries and command names, and read the snapshot the shell announces.
//
// Nothing here runs or expands anything of the user's: of everything a shell would expand, only `~`, `~/`, `$HOME` and `${HOME}` are
// understood. A word with `$(...)`, backticks, any other `$name`, `~user` is `unsafe`: it is not completed at all.

export type Quote = '' | "'" | '"';
export type Role = 'command' | 'arg' | 'redirect';
export type Kind = 'dir' | 'file' | 'cmd' | 'alias' | 'builtin' | 'func';
export type Item = { text: string; kind: Kind; display?: string };

export const MAX_LINE = 8000;
export const MAX_ITEMS = 200;

export type Word = {
  /** UTF-16 offsets in the line: the word starts here and is completed up to the caret. */
  from: number;
  to: number;
  /** line.slice(from, to), as typed. */
  raw: string;
  /** What the shell would see for it (quotes and escapes removed, `~` and `$HOME` expanded), up to the caret. */
  text: string;
  /** The quote still open at the caret. */
  quote: Quote;
  role: Role;
  /** Offset inside `raw` just after the last literal `/` (-1: none). `dirText` is `text` up to and including that slash. */
  dirEnd: number;
  dirText: string;
  /** The quote that is open where the file-name part starts (what that part must be escaped for). */
  nameQuote: Quote;
  /** The word is exactly `~`, `$HOME` or `${HOME}`. */
  home: boolean;
  /** `$(`, a backtick, any `$name` but HOME, `~user`: never completed. */
  unsafe: boolean;
  /** `dirEnd >= 0 || home`: the word is a path, whatever its position. */
  pathy: boolean;
};

// Words after which a command name comes again (`sudo gi|`), and shell keywords that open a command. A small list on purpose.
const PREFIX_COMMANDS = new Set(['sudo', 'doas', 'env', 'time', 'command', 'exec', 'nohup', 'xargs', 'nice', 'builtin', 'watch', 'stdbuf', 'setsid', 'ionice', 'caffeinate']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', 'coproc']);

type Cur = { from: number; text: string; dirEnd: number; dirText: string; nameQuote: Quote; unsafe: boolean; homeOnly: boolean; quoted: boolean };

/**
 * The word under the caret, split the way a shell would, and what role it plays (the first word of a command, an argument, the target of
 * a redirection). Only `line.slice(0, cursor)` is read. Returns null inside a comment.
 * Not understood on purpose: `sudo -u user cmd` (an option's value looks like a command), heredocs, arithmetic, `case` patterns.
 */
export const wordAt = (line: string, cursor: number, home: string): Word | null => {
  const end = Math.max(0, Math.min(cursor, line.length));
  let q: Quote = '';
  let w: Cur | null = null;
  let cmdPos = true;
  let afterPrefix = false;
  let redir = false;
  let comment = false;
  let glued = false; // the previous character closed a `$(...)`: a word right after it is part of that substitution's result

  const start = (i: number): Cur => {
    if (!w) { w = { from: i, text: '', dirEnd: -1, dirText: '', nameQuote: '', unsafe: glued, homeOnly: false, quoted: false }; glued = false; }
    return w;
  };
  const lit = (ch: string, i: number) => { // a literal character of the word, found at line[i]
    const c = start(i);
    c.text += ch;
    c.homeOnly = false;
    if (ch === '/') { c.dirEnd = i + 1 - c.from; c.dirText = c.text; c.nameQuote = q; }
  };
  const expandHome = (i: number) => { const c = start(i); if (c.text === '') c.homeOnly = true; c.text += home; };
  const finish = () => {
    const c = w;
    w = null;
    if (!c) return;
    if (redir) { redir = false; return; } // the target of a redirection: the command position does not change
    if (!cmdPos) return;
    if (!c.quoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(c.text)) return; // FOO=bar cmd
    if (!c.quoted && KEYWORDS.has(c.text)) return;
    if (!c.quoted && PREFIX_COMMANDS.has(c.text)) { afterPrefix = true; return; }
    if (afterPrefix && c.text.startsWith('-')) return; // sudo -E gi|
    cmdPos = false;
    afterPrefix = false;
  };
  const separator = () => { finish(); cmdPos = true; afterPrefix = false; redir = false; };

  for (let i = 0; i < end; i++) {
    const ch = line[i]!;
    if (comment) { if (ch === '\n') { comment = false; separator(); } continue; }

    if (q === "'") { if (ch === "'") q = ''; else lit(ch, i); continue; }

    if (q === '"') {
      if (ch === '"') q = '';
      else if (ch === '\\') {
        const n = line[i + 1];
        if (i + 1 >= end) continue; // a lone backslash at the caret: waits for its character
        if (n === '$' || n === '`' || n === '"' || n === '\\') { lit(n, i + 1); i++; } else if (n === '\n') i++;
        else lit('\\', i);
      } else if (ch === '$') {
        const n = line[i + 1];
        if (n === '{' && line.startsWith('{HOME}', i + 1) && i + 7 <= end) { expandHome(i); i += 6; } else if (n !== undefined && i + 1 < end && /[A-Za-z_{(0-9?$@*#!-]/.test(n)) {
          const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i + 1, end))?.[0];
          if (name === 'HOME') { expandHome(i); i += 4; } else { start(i).unsafe = true; if (name) i += name.length; }
        } else lit('$', i);
      } else if (ch === '`') start(i).unsafe = true;
      else lit(ch, i);
      continue;
    }

    // unquoted
    if (ch === '\\') {
      start(i); // (the word starts at the backslash)
      if (i + 1 >= end) continue; // a lone backslash at the caret
      const n = line[i + 1]!;
      if (n !== '\n') lit(n, i + 1);
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') { start(i).quoted = true; q = ch; continue; }
    if (ch === ' ' || ch === '\t') { finish(); continue; }
    if (ch === '#' && !w) { comment = true; continue; }
    if (ch === '~' && !w) {
      const n = line[i + 1];
      if (i + 1 >= end || n === '/') expandHome(i);
      else { const c = start(i); c.unsafe = true; c.text = '~'; }
      continue;
    }
    if (ch === '$') {
      const n = line[i + 1];
      if (n === '(' && i + 1 < end) continue; // `$(`: the "(" below starts a new command
      if (n === '{' && line.startsWith('{HOME}', i + 1) && i + 7 <= end) { expandHome(i); i += 6; continue; }
      if (n !== undefined && i + 1 < end && /[A-Za-z_{0-9?$@*#!-]/.test(n)) {
        const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i + 1, end))?.[0];
        if (name === 'HOME') { expandHome(i); i += 4; } else { start(i).unsafe = true; if (name) i += name.length; }
        continue;
      }
      lit('$', i);
      continue;
    }
    if (ch === '`') { start(i).unsafe = true; continue; }
    if (ch === '>' || ch === '<') {
      if (w && !(w as Cur).quoted && /^\d+$/.test((w as Cur).text)) w = null; // 2>file: the number is the file descriptor
      else if (w) finish();
      redir = true;
      continue;
    }
    if (ch === '&' && (line[i + 1] === '>' || (redir && !w))) continue; // &>file, >&2: part of the operator
    if (ch === ';' || ch === '&' || ch === '|' || ch === '(' || ch === ')' || ch === '\n') {
      separator();
      const n = line[i + 1];
      glued = ch === ')' && i + 1 < end && n !== undefined && !/[\s;&|()<>]/.test(n); // $(pwd)/x
      continue;
    }
    lit(ch, i);
  }

  if (comment) return null;
  const role: Role = redir ? 'redirect' : cmdPos ? 'command' : 'arg';
  const c = w as Cur | null;
  if (!c) return { from: end, to: end, raw: '', text: '', quote: q, role, dirEnd: -1, dirText: '', nameQuote: '', home: false, unsafe: false, pathy: false };
  const isHome = c.homeOnly && c.dirEnd === -1;
  return {
    from: c.from, to: end, raw: line.slice(c.from, end), text: c.text, quote: q, role, dirEnd: c.dirEnd, dirText: c.dirText,
    nameQuote: c.nameQuote, home: isHome, unsafe: c.unsafe, pathy: c.dirEnd >= 0 || isHome,
  };
};

// ---- writing a name back into the line --------------------------------------------------------------------------------------

/** `name` as it must be typed inside `quote` (open at that point) so that the shell reads it back as `name`. */
export const escapeName = (name: string, quote: Quote): string => {
  if (quote === "'") return name.replace(/'/g, "'\\''");
  if (quote === '"') return name.replace(/[\\"$`]/g, '\\$&');
  return name.replace(/[^\p{L}\p{N}\p{M}\p{So}_@%+:,./-]/gu, '\\$&'); // also `~ = # ^ ! * ? [ ] ( ) { } ; & | < > ' " space`: all harmless escaped
};

/** What goes after an accepted candidate: nothing after a folder (the name goes on), else the closing quote and a space. */
export const terminatorOf = (kind: Kind, closing: Quote): string => (kind === 'dir' ? '' : `${closing} `);

/** Longest common start of the candidates' texts, cut where it would leave an escape or a character half written. The first `head`
 *  characters are what the user already typed (an opening quote, earlier folders): they are never cut. */
export const commonPrefix = (texts: readonly string[], nameQuote: Quote = '', head = 0): string => {
  if (!texts.length) return '';
  let p = texts[0]!;
  for (const t of texts) {
    let i = 0;
    const n = Math.min(p.length, t.length);
    while (i < n && p.charCodeAt(i) === t.charCodeAt(i)) i++;
    p = p.slice(0, i);
    if (!p) break;
  }
  const last = p.charCodeAt(p.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) p = p.slice(0, -1); // half of an emoji
  if (nameQuote === "'") {
    for (let i = head; i < p.length; i++) if (p[i] === "'") { if (p.startsWith("'\\''", i)) i += 3; else { p = p.slice(0, i); break; } }
  } else {
    let k = 0;
    while (p.length - 1 - k >= head && p[p.length - 1 - k] === '\\') k++;
    if (k % 2 === 1) p = p.slice(0, -1); // a backslash whose character was not shared
  }
  return p;
};

// ---- candidates -------------------------------------------------------------------------------------------------------------

/** A name we are willing to offer or to put in a line: no control characters, no U+FFFD (a name that is not UTF-8), a sane length. */
export const validName = (n: string): boolean => n.length > 0 && n.length <= 1024 && n !== '.' && n !== '..' && !/[\u0000-\u001f\u007f\ufffd]/.test(n);
// Command names: letters, digits and the usual punctuation of a command name.
export const SAFE_COMMAND = /^[\p{L}\p{N}_.+:@%^,-]+$/u;

export const byName = (a: string, b: string): number => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0; // case-insensitive first, then exact: stable and predictable
};

/** The names of a folder that match what is typed (not hidden ones unless the typed name starts with "."), in order, before any stat. */
export const matchNames = (prefix: string, names: readonly string[]): string[] => {
  const hiddenOk = prefix.startsWith('.');
  const out: string[] = [];
  for (const n of names) if (n.startsWith(prefix) && (hiddenOk || !n.startsWith('.')) && validName(n)) out.push(n);
  if (hiddenOk && '..'.startsWith(prefix) && prefix.length > 0) out.push('..');
  return out.sort(byName);
};

/** An entry of a folder, ready to be written into the line (`typed` = what the user typed up to and including the last slash). */
export const pathItem = (word: Word, name: string, isDir: boolean): Item => ({
  text: word.raw.slice(0, Math.max(word.dirEnd, 0)) + escapeName(name, word.nameQuote) + (isDir ? '/' : ''),
  kind: isDir ? 'dir' : 'file',
  display: isDir ? `${name}/` : name,
});

export type Snapshot = { aliases: string[]; builtins: string[]; funcs: string[]; path: string[] };
const SNAP_LIMITS = { aliases: 5000, builtins: 2000, funcs: 5000, path: 200 };

/** Reads what the shell announced (see init.zsh / init.bash): `[p]` PATH on one line, then `[a]` aliases, `[b]` builtins and keywords,
 *  `[f]` functions, one name per line. Anything odd is dropped; private names (starting with _ or +) never show up. */
export const parseSnapshot = (text: string): Snapshot => {
  const snap: Snapshot = { aliases: [], builtins: [], funcs: [], path: [] };
  let sect: '' | 'p' | 'a' | 'b' | 'f' = '';
  for (const line of text.split('\n')) {
    if (line === '[p]') { sect = 'p'; continue; }
    if (line === '[a]') { sect = 'a'; continue; }
    if (line === '[b]') { sect = 'b'; continue; }
    if (line === '[f]') { sect = 'f'; continue; }
    if (!sect || !line) continue;
    if (sect === 'p') { for (const d of line.split(':')) if (d.startsWith('/') && snap.path.length < SNAP_LIMITS.path && !snap.path.includes(d)) snap.path.push(d); continue; }
    if (line.length > 200 || !SAFE_COMMAND.test(line)) continue;
    if (sect !== 'a' && (line.startsWith('_') || line.startsWith('+'))) continue; // completion helpers and the like
    const list = sect === 'a' ? snap.aliases : sect === 'b' ? snap.builtins : snap.funcs;
    if (list.length < SNAP_LIMITS[sect === 'a' ? 'aliases' : sect === 'b' ? 'builtins' : 'funcs']) list.push(line);
  }
  return snap;
};

/** Command candidates from the shell's own names (aliases, then functions, then builtins: the order a shell resolves them) and from
 *  PATH names already known to be executable. A name is offered once, as the first kind that has it. */
export const commandItems = (prefix: string, groups: { aliases: readonly string[]; funcs: readonly string[]; builtins: readonly string[]; path: readonly string[] }): { items: Item[]; truncated: boolean } => {
  const seen = new Set<string>();
  const items: Item[] = [];
  const add = (names: readonly string[], kind: Kind) => {
    for (const n of names) if (n.startsWith(prefix) && !seen.has(n)) { seen.add(n); items.push({ text: n, kind }); }
  };
  add(groups.aliases, 'alias');
  add(groups.funcs, 'func');
  add(groups.builtins, 'builtin');
  add(groups.path, 'cmd');
  items.sort((a, b) => byName(a.text, b.text));
  const truncated = items.length > MAX_ITEMS;
  return { items: items.slice(0, MAX_ITEMS), truncated };
};

export type CompleteResult = {
  items: Item[];
  replaceFrom: number;
  replaceTo: number;
  common: string;
  /** The quote to close after a file or command that is accepted (see terminatorOf). */
  closing: Quote;
  /** The answer may be incomplete: the time budget ran out, or there are more than MAX_ITEMS matches. */
  partial: boolean;
};

export const emptyResult = (at: number): CompleteResult => ({ items: [], replaceFrom: at, replaceTo: at, common: '', closing: '', partial: false });

/** What the panel types into the line when a candidate is accepted: the line, and where the caret goes. */
export const applyItem = (line: string, from: number, to: number, item: Item, closing: Quote): { line: string; caret: number } => {
  let add = terminatorOf(item.kind, closing);
  if (add.endsWith(' ') && /\s/.test(line[to] ?? '')) add = add.slice(0, -1); // a space is already there
  const text = item.text + add;
  return { line: line.slice(0, from) + text + line.slice(to), caret: from + text.length };
};
