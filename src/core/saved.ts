// Saved commands: the list the service keeps under OPENCHAMBER_SERVICE_DATA_DIR/saved-commands/saved.json and the rules both sides
// (service and panel) apply to what goes in it. Pure: no files, no network. Nothing here ever RUNS a saved command; the service only stores
// text, and the panel only puts it in the editor for the owner to read and run.
//
// File format (version 1; new, it does not touch termblocks-state):  { "v": 1, "commands": [ { "id", "name", "command", "createdAt", "updatedAt" } ] }
// Unknown extra fields are ignored on read (and dropped on the next write); a newer `v` is not understood and the file is set aside as .bad.

export const SAVED_FORMAT = 1;
export const SAVED_FILE = 'saved.json';
export const MAX_SAVED = 200;
export const NAME_MAX = 80;
export const COMMAND_MAX = 8000;
export const BODY_MAX = 64 * 1024; // a request body for /saved
export const ID_RE = /^c[0-9a-f]{12}$/;

export type SavedCommand = { id: string; name: string; command: string; createdAt: number; updatedAt: number };

// eslint-disable-next-line no-control-regex
const CONTROL_NAME = /[\u0000-\u001f\u007f\u2028\u2029]/;
// A command may hold line breaks (the editor is a multi-line field) and tabs; any other control character is refused (an ESC could rewrite
// what the editor shows), and so is CR (a lone CR makes a line look like it ends where it does not).
// eslint-disable-next-line no-control-regex
const CONTROL_COMMAND = /[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029]/;

export type Checked = { ok: true; name: string; command: string } | { ok: false; error: string };

/** Strict checking of what a client sends: types, lengths, characters. The name is trimmed; the command keeps its inner whitespace (only trailing blank lines are cut). */
export const checkInput = (name: unknown, command: unknown): Checked => {
  if (typeof name !== 'string') return { ok: false, error: 'name must be a string' };
  if (typeof command !== 'string') return { ok: false, error: 'command must be a string' };
  const n = name.trim();
  if (!n) return { ok: false, error: 'name cannot be empty' };
  if (n.length > NAME_MAX) return { ok: false, error: `name can have at most ${NAME_MAX} characters` };
  if (CONTROL_NAME.test(n)) return { ok: false, error: 'name cannot contain line breaks or control characters' };
  const c = command.replace(/\s+$/, '');
  if (!c.trim()) return { ok: false, error: 'command cannot be empty' };
  if (c.length > COMMAND_MAX) return { ok: false, error: `command can have at most ${COMMAND_MAX} characters` };
  if (CONTROL_COMMAND.test(c)) return { ok: false, error: 'command cannot contain control characters (only line breaks and tabs)' };
  return { ok: true, name: n, command: c };
};

const isSafeTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < 4e15;

/** One item of a file; null when it is not a well-formed saved command (that item is dropped, the rest is kept). */
const parseItem = (v: unknown): SavedCommand | null => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null;
  const c = checkInput(o.name, o.command);
  if (!c.ok) return null;
  const createdAt = isSafeTime(o.createdAt) ? o.createdAt : 0;
  const updatedAt = isSafeTime(o.updatedAt) ? o.updatedAt : createdAt;
  return { id: o.id, name: c.name, command: c.command, createdAt, updatedAt };
};

export type ParsedSaved = { commands: SavedCommand[]; dropped: number };

/** Null when the text is not our file at all (not JSON, not an object, other version, `commands` not a list): the caller sets it aside. */
export const parseSaved = (text: string): ParsedSaved | null => {
  if (text.length > 4 * 1024 * 1024) return null;
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.v !== SAVED_FORMAT || !Array.isArray(o.commands)) return null;
  const seen = new Set<string>();
  const commands: SavedCommand[] = [];
  let dropped = 0;
  for (const item of o.commands) {
    const p = parseItem(item);
    if (!p || seen.has(p.id) || commands.length >= MAX_SAVED) { dropped++; continue; }
    seen.add(p.id);
    commands.push(p);
  }
  return { commands, dropped };
};

export const serializeSaved = (commands: readonly SavedCommand[]): string =>
  JSON.stringify({ v: SAVED_FORMAT, commands: commands.map((c) => ({ id: c.id, name: c.name, command: c.command, createdAt: c.createdAt, updatedAt: c.updatedAt })) });

/** What the panel gets back from the service (and re-validates item by item: it trusts nothing). Null when the answer is not shaped like ours. */
export const parseSavedAnswer = (v: unknown): { commands: SavedCommand[]; persistent: boolean; bad: number } | null => {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.commands) || typeof o.persistent !== 'boolean') return null;
  const commands: SavedCommand[] = [];
  for (const item of o.commands.slice(0, MAX_SAVED)) { const p = parseItem(item); if (p) commands.push(p); }
  return { commands, persistent: o.persistent, bad: typeof o.bad === 'number' && Number.isSafeInteger(o.bad) && o.bad > 0 ? Math.min(o.bad, 1000) : 0 };
};

// ---- the list itself (what the service does with a request) -----------------------------------------------------------------------------

export type Mutation =
  | { ok: true; commands: SavedCommand[]; item: SavedCommand }
  | { ok: false; status: 400 | 404 | 409; error: string };

/** A new list with `item` added (no id) or replaced (id). Order: newest first. `makeId` is the service's (ids are never the client's). */
export const upsert = (list: readonly SavedCommand[], input: { id?: unknown; name: unknown; command: unknown }, now: number, makeId: () => string): Mutation => {
  const c = checkInput(input.name, input.command);
  if (!c.ok) return { ok: false, status: 400, error: c.error };
  if (input.id !== undefined) {
    if (typeof input.id !== 'string' || !ID_RE.test(input.id)) return { ok: false, status: 400, error: 'id is not valid' };
    const at = list.findIndex((x) => x.id === input.id);
    if (at === -1) return { ok: false, status: 404, error: 'no such saved command' };
    const item: SavedCommand = { ...list[at]!, name: c.name, command: c.command, updatedAt: now };
    const next = list.slice();
    next[at] = item;
    return { ok: true, commands: next, item };
  }
  if (list.length >= MAX_SAVED) return { ok: false, status: 409, error: `at most ${MAX_SAVED} saved commands: delete one first` };
  let id = makeId();
  for (let k = 0; k < 8 && list.some((x) => x.id === id); k++) id = makeId();
  if (list.some((x) => x.id === id)) return { ok: false, status: 409, error: 'could not make a new id' };
  const item: SavedCommand = { id, name: c.name, command: c.command, createdAt: now, updatedAt: now };
  return { ok: true, commands: [item, ...list], item };
};

export const remove = (list: readonly SavedCommand[], id: unknown): { ok: true; commands: SavedCommand[] } | { ok: false; status: 400 | 404; error: string } => {
  if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, status: 400, error: 'id is not valid' };
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return { ok: false, status: 404, error: 'no such saved command' };
  return { ok: true, commands: next };
};

// ---- a warning about secrets ------------------------------------------------------------------------------------------------------------

// The command is kept on disk as plain text (0600). These patterns only catch the obvious (a value after token=, --password, a Bearer header, well-known
// key shapes, a password inside a URL, a few tools' password options); they are a warning, never a block, and they miss plenty. A value that is itself a
// {{parameter}} is fine.
//
// The start of a name is "not a letter or digit before it" (`(?<![A-Za-z0-9])`), NOT `\b`: `_` is a word character, so `\b` would not see TOKEN inside GITHUB_TOKEN.
// `auth` alone is not a keyword (`--author=me`, `AUTHOR=me` are not secrets); `authorization` and `auth_token` / `_authToken` (npm) are.
const NOT_A_VALUE = String.raw`(?!\{\{)`;
const KEY = String.raw`(?:token|secret|passw(?:or)?d|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|auth[_-]?token|authorization)`;
const SECRET_PATTERNS: { re: RegExp; what: string }[] = [
  // GITHUB_TOKEN=x, export NPM_TOKEN=x, DB_PASSWORD=x, OPENAI_API_KEY=x, AWS_SECRET_ACCESS_KEY=x, //registry/:_authToken=x, password: x, X-Api-Key: x
  // (not TOKEN_FILE=/path, and not "Authorization: Bearer …", which has its own pattern)
  { re: new RegExp(String.raw`(?<![A-Za-z0-9])${KEY}(?![_-](?:file|path|dir|url|name)\b)[A-Za-z0-9_-]{0,20}\s*[=:]\s*(?!\{\{|Bearer\s)["']?[^\s"'{]`, 'i'), what: 'a value after token / secret / password / key' },
  { re: new RegExp(String.raw`--(?!no-)(?:[a-z]+-)?(?:password|passwd|pass|token|secret|api-key|apikey)(?:=|\s+)${NOT_A_VALUE}["']?[^\s"'{-]`, 'i'), what: 'a --password / --token style option with a value' },
  { re: /\bBearer\s+(?!\{\{)[A-Za-z0-9._~+/=-]{8,}/, what: 'a Bearer token' },
  { re: /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})/, what: 'something shaped like an API key' },
  { re: /:\/\/[^\s/:@]+:(?!\{\{)[^\s/@]+@/, what: 'a password inside a URL' },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, what: 'a private key' },
  // `-p x` alone is far too common (mkdir -p, ssh -p 22), so only where the tool is known to take a password with it.
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])(?:docker|podman|nerdctl)\s+login\b[^\n]*\s-p\s*${NOT_A_VALUE}["']?[^\s"'{-]`), what: 'a password after -p (docker login)' },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])mysql(?:dump|admin|pump|sh)?\b[^\n]*\s-p\s*${NOT_A_VALUE}["']?[^\s"'{-]`), what: 'a password after -p (mysql; it may be a database name: -p alone asks for the password)' },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])sshpass\b[^\n]*\s-p\s*${NOT_A_VALUE}["']?[^\s"'{-]`), what: 'a password after -p (sshpass)' },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])(?:curl|wget|http|https|xh)\b[^\n]*\s(?:-u|--user|--proxy-user)(?:\s+|=)["']?[^\s:"'{]+:${NOT_A_VALUE}[^\s"']`), what: 'user:password after -u / --user' },
  { re: new RegExp(String.raw`(?<![A-Za-z0-9_-])redis-cli\b[^\n]*\s-a\s+${NOT_A_VALUE}["']?[^\s"'{-]`), what: 'a password after -a (redis-cli)' },
  { re: /(?<![A-Za-z0-9_-])gh\s+auth\s+login\b[^\n]*--with-token\b/, what: 'gh auth login --with-token (the token is usually piped in: do not put it here)' },
];

/** Short descriptions of what looks like a secret in `command` (empty when nothing obvious). Looks at no more than the first 8000 characters. */
export const secretHints = (command: string): string[] => {
  const text = command.length > COMMAND_MAX ? command.slice(0, COMMAND_MAX) : command;
  const out: string[] = [];
  for (const p of SECRET_PATTERNS) if (p.re.test(text)) out.push(p.what);
  return out;
};

/** A one-line preview of a command for lists (line breaks shown as ↵, cut with …), never longer than `max` characters. */
export const previewCommand = (command: string, max = 120): string => {
  const one = command.replace(/\n/g, ' ↵ ').replace(/\t/g, ' ');
  return one.length <= max ? one : `${one.slice(0, max - 1)}…`;
};

/** The text of the form with every line break as LF (a CR makes a line look like it ends where it does not; the service refuses CR, so the panel fixes it before sending). */
export const normalizeNewlines = (text: string): string => text.replace(/\r\n?/g, '\n');

/** How many matches the palette draws at most, and the line that says so when there were more. */
export const PALETTE_MAX = 60;
export const moreLabel = (total: number, shown: number): string => (total > shown ? `${total - shown} more — type to search` : '');
