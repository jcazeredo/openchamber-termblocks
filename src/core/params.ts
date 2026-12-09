// Parameters in a saved command: `{{name}}` and `{{name=default}}`, found, listed and filled in. Pure: nothing here runs anything, and nothing here
// touches a shell or a file; the result of an expansion is only TEXT that the panel puts in the editor for the owner to read and run (or not).
//
// Syntax (what is a parameter and what is not):
//   {{name}}           a parameter. name = a letter or _, then letters, digits, _ or -, at most 32 characters in all.
//   {{name=default}}   the same, with a default (what is used when the field is left empty). The default runs to the first `}}`; it cannot hold a
//                      line break or any other control character, nor `{{`, and has at most 200 characters. It is not trimmed.
//   \{{                a literal `{{` (the backslash is removed on expansion). `\\{{` is a literal backslash? NO: only the ONE backslash right before
//                      `{{` is consumed, so `\\{{x}}` expands to `\` followed by the text `{{x}}`; a command that really needs a backslash right
//                      before a parameter cannot be written (use a default or a space).
//   anything else between braces (`{{ name }}`, `{{.Names}}`, `{{json .}}`, `{{a b}}`, `{{x`) is NOT a parameter: it stays exactly as written, so Go
//                      templates, Docker `--format '{{.Names}}'` and the like keep working. (`docker ps --format {{Names}}` WOULD be read as a parameter:
//                      write `\{{Names}}`.)
//   A parameter is replaced in ONE pass: a value is never searched again, so a value containing `{{x}}` stays as text.
//
// Expansion is plain substitution, with NO shell quoting or escaping: a value like `a; rm -rf ~` becomes part of the command, which is why the panel
// shows the final command in the editor before anything runs, and why values with line breaks or control characters are refused (checkValue).
//
// Cost: one pass over the text (the search for the closing `}}` only ever moves forward), so a 1 MB command is not a problem.

export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,31}$/;
export const MAX_PARAMS = 20; // distinct parameters in one command
export const MAX_DEFAULT = 200;
export const MAX_VALUE = 2000;
const WINDOW = 32 + 1 + MAX_DEFAULT + 8; // a closing `}}` farther than this from its `{{` cannot make a parameter

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export type TextToken = { t: 'text'; s: string };
export type ParamToken = { t: 'param'; name: string; def: string | null; start: number; end: number; raw: string };
export type Token = TextToken | ParamToken;
export type Parsed = {
  tokens: Token[];
  /** `{{...}}` spans that are NOT parameters (and not escaped): they stay as written. At most 20 are listed. */
  literals: string[];
};

/** The text cut into plain text and parameters. `start`/`end` are offsets into the ORIGINAL text. */
export const parseTemplate = (text: string): Parsed => {
  const tokens: Token[] = [];
  const literals: string[] = [];
  let buf = '';
  let i = 0;
  let close = -2; // the position of the next `}}` known so far (-1 = there is none any more)
  const flush = () => { if (buf) { tokens.push({ t: 'text', s: buf }); buf = ''; } };
  while (i < text.length) {
    const k = text.indexOf('{{', i);
    if (k === -1) { buf += text.slice(i); break; }
    if (k > i && text.charCodeAt(k - 1) === 0x5c) { // an escape: the backslash is dropped, `{{` stays as text (the text is never cut back, so no quadratic cost)
      buf += text.slice(i, k - 1) + '{{';
      i = k + 2;
      continue;
    }
    if (k > i) buf += text.slice(i, k);
    if (close !== -1 && close < k + 2) close = text.indexOf('}}', k + 2);
    if (close === -1 || close - (k + 2) > WINDOW) { buf += '{'; i = k + 1; continue; }
    const inner = text.slice(k + 2, close);
    const eq = inner.indexOf('=');
    const name = eq === -1 ? inner : inner.slice(0, eq);
    const def = eq === -1 ? null : inner.slice(eq + 1);
    if (NAME_RE.test(name) && (def === null || (def.length <= MAX_DEFAULT && !CONTROL.test(def) && !def.includes('{{')))) {
      flush();
      tokens.push({ t: 'param', name, def, start: k, end: close + 2, raw: text.slice(k, close + 2) });
      i = close + 2;
    } else {
      if (literals.length < 20 && inner.length > 0 && !inner.includes('{{') && !CONTROL.test(inner)) literals.push(text.slice(k, close + 2));
      buf += '{'; // only one brace: `{{{x}}}` still has its `{{x}}` (a look-alike never hides the parameter right after it)
      i = k + 1;
    }
  }
  flush();
  return { tokens, literals };
};

export type Param = { name: string; def: string | null };

/** The distinct parameters in the order they first appear. A name that appears twice keeps the first default that was given. */
export const extractParams = (text: string): Param[] => {
  const out = new Map<string, Param>();
  for (const t of parseTemplate(text).tokens) {
    if (t.t !== 'param') continue;
    const have = out.get(t.name);
    if (!have) out.set(t.name, { name: t.name, def: t.def });
    else if (have.def === null && t.def !== null) have.def = t.def;
  }
  return [...out.values()];
};

export type Issue =
  | { kind: 'too-many'; count: number }
  | { kind: 'conflicting-defaults'; name: string }
  | { kind: 'not-a-parameter'; text: string };

/** Things worth telling the owner when a command is saved (none of them stops it from being saved except too-many). */
export const templateIssues = (text: string): Issue[] => {
  const { tokens, literals } = parseTemplate(text);
  const issues: Issue[] = [];
  const defs = new Map<string, string | null>();
  const bad = new Set<string>();
  for (const t of tokens) {
    if (t.t !== 'param') continue;
    if (defs.has(t.name) && t.def !== null && defs.get(t.name) !== null && defs.get(t.name) !== t.def) bad.add(t.name);
    if (!defs.has(t.name) || defs.get(t.name) === null) defs.set(t.name, t.def);
  }
  if (defs.size > MAX_PARAMS) issues.push({ kind: 'too-many', count: defs.size });
  for (const name of bad) issues.push({ kind: 'conflicting-defaults', name });
  for (const l of literals) issues.push({ kind: 'not-a-parameter', text: l });
  return issues;
};

/** Writes `{{` as `\{{` so that text which must stay literal is not read as a parameter. */
export const escapeBraces = (text: string): string => text.replace(/\{\{/g, '\\{{');

export type ValueProblem = 'line-break' | 'control' | 'too-long';
/** Null when `value` is fine. A value never holds a line break (it would run as a second command) or any control character. */
export const checkValue = (value: string): ValueProblem | null => {
  if (value.length > MAX_VALUE) return 'too-long';
  if (value.includes('\n') || value.includes('\r') || value.includes('\u2028') || value.includes('\u2029')) return 'line-break';
  if (CONTROL.test(value)) return 'control';
  return null;
};
export const valueMessage = (p: ValueProblem): string =>
  p === 'line-break' ? 'A value cannot contain a line break (it would run as another command).'
    : p === 'control' ? 'A value cannot contain control characters (tabs, escapes…).'
      : `A value can have at most ${MAX_VALUE} characters.`;

export type Segment = { text: string; kind: 'text' | 'value' | 'default' | 'missing' };

/**
 * The text with the parameters filled in, cut into pieces so a view can mark which parts came from a value, which from a default and which are still
 * unfilled (`missing`: the placeholder is kept as written, `{{name}}` or `{{name=...}}` is not possible there because a default would have filled it).
 * A value that is empty counts as not given. Values are NOT checked here (see checkValue); they are used as text and never searched again.
 */
export const expandSegments = (text: string, values: Readonly<Record<string, string>>): Segment[] => {
  const out: Segment[] = [];
  const add = (s: string, kind: Segment['kind']) => { if (!s) return; const last = out[out.length - 1]; if (last && last.kind === kind) last.text += s; else out.push({ text: s, kind }); };
  for (const t of parseTemplate(text).tokens) {
    if (t.t === 'text') { add(t.s, 'text'); continue; }
    const v = Object.prototype.hasOwnProperty.call(values, t.name) ? values[t.name] : undefined;
    if (v !== undefined && v !== '') add(v, 'value');
    else if (t.def !== null) add(t.def, 'default');
    else add(t.raw, 'missing');
  }
  return out;
};

export type Expansion = { text: string; unresolved: string[] };

/** The command with the parameters filled in: a value, else the default, else the placeholder stays. `unresolved` lists those, in order, once each. */
export const expand = (text: string, values: Readonly<Record<string, string>>): Expansion => {
  const unresolved: string[] = [];
  const seen = new Set<string>();
  let out = '';
  for (const t of parseTemplate(text).tokens) {
    if (t.t === 'text') { out += t.s; continue; }
    const v = Object.prototype.hasOwnProperty.call(values, t.name) ? values[t.name] : undefined;
    if (v !== undefined && v !== '') out += v;
    else if (t.def !== null) out += t.def;
    else { out += t.raw; if (!seen.has(t.name)) { seen.add(t.name); unresolved.push(t.name); } }
  }
  return { text: out, unresolved };
};

export type Placeholder = { name: string; start: number; end: number };

/** The placeholders of `names` that are still in `text` (what a command from the palette left for the owner to fill in), in order. */
export const findPlaceholders = (text: string, names: ReadonlySet<string>): Placeholder[] => {
  const out: Placeholder[] = [];
  for (const t of parseTemplate(text).tokens) if (t.t === 'param' && names.has(t.name)) out.push({ name: t.name, start: t.start, end: t.end });
  return out;
};

export type EditorText = { text: string; names: Set<string> };

/**
 * What goes into the editor when a saved command is chosen: the template with the escapes (`\{{`) resolved and every parameter left as written, `{{name}}` or
 * `{{name=default}}`, so the owner sees what has to be filled in. Nothing is expanded and nothing runs. `names` = the parameters that are left.
 */
export const toEditorText = (template: string): EditorText => {
  const names = new Set<string>();
  let text = '';
  for (const t of parseTemplate(template).tokens) {
    if (t.t === 'text') text += t.s;
    else { text += t.raw; names.add(t.name); }
  }
  return { text, names };
};

/** The next (dir 1) or previous (dir -1) placeholder after the selection, going round; null when there is none. */
export const stepPlaceholder = (list: readonly Placeholder[], selStart: number, selEnd: number, dir: 1 | -1): Placeholder | null => {
  if (!list.length) return null;
  if (dir === 1) return list.find((p) => p.start >= selEnd && !(p.start === selStart && p.end === selEnd)) ?? list[0]!;
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.end <= selStart) return list[i]!;
  return list[list.length - 1]!;
};

/**
 * The text with the placeholders of `names` that have a default replaced by it (the ones without a default stay). `open` = how many placeholders
 * are still there afterwards (they need a value); `filled` = how many defaults were used.
 */
export const fillDefaults = (text: string, names: ReadonlySet<string>): { text: string; open: string[]; filled: number } => {
  const open: string[] = [];
  let out = '';
  let filled = 0;
  let last = 0;
  for (const t of parseTemplate(text).tokens) {
    if (t.t === 'text') continue;
    if (!names.has(t.name)) continue;
    out += text.slice(last, t.start);
    last = t.end;
    if (t.def !== null) { out += t.def; filled++; } else { out += t.raw; if (!open.includes(t.name)) open.push(t.name); }
  }
  return { text: out + text.slice(last), open, filled };
};
