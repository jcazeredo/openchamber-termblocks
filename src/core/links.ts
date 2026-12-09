// Finds what to make clickable in one line of output: http(s) URLs and `file:line[:col]` paths. Pure: it reads TEXT and returns ranges
// (UTF-16 offsets into that text); the renderer (core/ansi.ts lineHtml) cuts its runs at those offsets, so escaping and styles are untouched.
//
// What it promises:
//   - only http:// and https:// are ever a URL (never javascript:, data:, file:, ...), and a candidate must also pass safeHttpUrl() (which the
//     panel runs again at click time) before host.openUrl sees it: at most 2000 characters (the SDK's limit for openUrl), no whitespace,
//     control characters, quotes, angle brackets, backticks or backslashes, a real host;
//   - a URL ends at whitespace or one of < > " ' ` \ (and typographic quotes); trailing . , ; : ! ? are not part of it, and a closing ) ] } only
//     when it has no opener inside the URL ("(see https://x.org/a)" does not take the ")", "https://en.wikipedia.org/wiki/Foo_(bar)" keeps it);
//   - a URL split across two lines (or two chunks of output) is NOT joined: each line is looked at on its own;
//   - bounded work: no regular expression that can backtrack, every scan is a single pass with a cap (a 1 MB line without a space costs a few
//     milliseconds), only the first MAX_LINE_SCAN characters of a line are searched, and at most MAX_LINKS_PER_LINE links are returned.
// A path is `name.ext:LINE` or `name.ext:LINE:COL` (the line number is required: it is what tells "src/a.ts:12" from "12:30" or "host:80").

export const MAX_URL = 2000; // GUEST_ATTACH_URL_MAX: what host.openUrl accepts
export const MAX_PATH = 1024;
export const MAX_LINE_SCAN = 20_000;
export const MAX_LINKS_PER_LINE = 20;
export const MAX_LINKS_PER_BLOCK = 2000;

export type UrlLink = { kind: 'url'; start: number; end: number; url: string };
export type PathLink = { kind: 'path'; start: number; end: number; path: string; line: number; col: number | null };
export type Link = UrlLink | PathLink;

/** `path:line` or `path:line:col`, as it is copied. */
export const pathText = (l: PathLink): string => `${l.path}:${l.line}${l.col === null ? '' : `:${l.col}`}`;

/** The URL itself if it is a plain http(s) URL host.openUrl may be given; null otherwise. Used when detecting AND when a link is clicked. */
export const safeHttpUrl = (u: string): string | null => {
  if (typeof u !== 'string' || u.length === 0 || u.length > MAX_URL) return null;
  if (!/^https?:\/\//i.test(u)) return null;
  if (/[\u0000-\u0020\u007f-\u009f<>"'`\\\u2028\u2029]/.test(u)) return null;
  try {
    const p = new URL(u);
    if ((p.protocol !== 'http:' && p.protocol !== 'https:') || !p.hostname) return null;
  } catch { return null; }
  return u;
};

const isUrlStop = (c: number): boolean =>
  c <= 0x20 || c === 0x7f || c === 0x3c /* < */ || c === 0x3e /* > */ || c === 0x22 /* " */ || c === 0x27 /* ' */ || c === 0x60 /* ` */ || c === 0x5c /* \ */
  || (c >= 0x80 && c <= 0xa0) || c === 0xab || c === 0xbb || (c >= 0x2000 && c <= 0x200f) || c === 0x2018 || c === 0x2019 || c === 0x201c || c === 0x201d
  || c === 0x2028 || c === 0x2029 || c === 0x3000 || c === 0xfeff;
const TRAILING = new Set(['.', ',', ';', ':', '!', '?', '…', '*']);
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

const isAlnum = (c: number) => (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
const isScheme = (c: number) => isAlnum(c) || c === 0x2b || c === 0x2d || c === 0x2e; // letters, digits, + - .
const lower = (c: number) => (c >= 0x41 && c <= 0x5a ? c + 32 : c);
const scheme = (t: string, k: number): number => { // start of "http" / "https" ending right before t[k] ("://"), or -1
  if (k >= 5 && lower(t.charCodeAt(k - 5)) === 0x68 && t.slice(k - 5, k).toLowerCase() === 'https') return k - 5;
  if (k >= 4 && t.slice(k - 4, k).toLowerCase() === 'http') return k - 4;
  return -1;
};

const findUrls = (t: string, limit: number, max: number): UrlLink[] => {
  const out: UrlLink[] = [];
  let from = 0;
  while (out.length < max) {
    const k = t.indexOf('://', from);
    if (k === -1 || k >= limit) break;
    from = k + 3;
    const s = scheme(t, k);
    if (s === -1 || (s > 0 && isScheme(t.charCodeAt(s - 1)))) continue; // "xhttp://", "git+https://": not ours
    const bodyStart = k + 3;
    const cap = Math.min(limit, bodyStart + MAX_URL);
    let e = bodyStart;
    while (e < cap && !isUrlStop(t.charCodeAt(e))) e++;
    if (e === cap && e < t.length && !isUrlStop(t.charCodeAt(e))) { // still going at the cap: too long (or cut by the scan limit); skipped whole, so the next search starts after it
      from = Math.max(from, e);
      continue;
    }
    // trailing punctuation and closers that have no opener inside
    const closes: Record<string, number> = { ')': 0, ']': 0, '}': 0 };
    const opened: Record<string, number> = { '(': 0, '[': 0, '{': 0 };
    for (let i = bodyStart; i < e; i++) { const ch = t[i]!; if (ch in opened) opened[ch]!++; else if (ch in closes) closes[ch]!++; }
    while (e > bodyStart) {
      const ch = t[e - 1]!;
      if (TRAILING.has(ch)) { e--; continue; }
      const pair = PAIRS[ch];
      if (pair !== undefined && closes[ch]! > opened[pair]!) { closes[ch]!--; e--; continue; }
      break;
    }
    if (e <= bodyStart) continue;
    const first = t.charCodeAt(bodyStart);
    if (!(isAlnum(first) || first === 0x5b /* [ */)) continue; // "http://" alone, "http://.", "http:///x"
    const url = safeHttpUrl(t.slice(s, e));
    if (!url) { from = Math.max(from, e); continue; }
    out.push({ kind: 'url', start: s, end: e, url });
    from = Math.max(from, e);
  }
  return out;
};

// ---- paths -------------------------------------------------------------------------------------------------------------------------

const isPathAscii = (c: number): boolean => isAlnum(c) || c === 0x5f || c === 0x2e || c === 0x2f || c === 0x7e || c === 0x40 || c === 0x2b || c === 0x25 || c === 0x2d; // _ . / ~ @ + % -
const NON_WORD = /[^\p{L}\p{N}\p{M}]/u;
const isPathChar = (t: string, i: number): boolean => { const c = t.charCodeAt(i); return c < 0x80 ? isPathAscii(c) : !NON_WORD.test(t[i]!); };
const isDigit = (c: number) => c >= 0x30 && c <= 0x39;

// Extensions accepted for a bare "name.ext:12" (no directory in it): a closed list, so "example.com:443" or "10.0.0.1:80" are not paths.
const KNOWN_EXT = new Set(('ts tsx js jsx mjs cjs mts cts py pyi rb go rs c h cc cpp cxx hpp hh java kt kts swift cs fs php sh bash zsh fish ps1 json jsonc yaml yml toml ini cfg conf '
  + 'md mdx txt rst html htm css scss sass less vue svelte astro sql lua pl pm ex exs erl hrl hs ml mli scala clj cljs dart r m mm xml xsl lock log tf tfvars hcl gradle proto zig nim jl csv tsv '
  + 'env dockerfile makefile mk cmake bzl nix tex bib ipynb vim el').split(' '));
const KNOWN_NAMES = new Set(['Makefile', 'Dockerfile', 'Rakefile', 'Gemfile', 'Jenkinsfile', 'Procfile', 'Vagrantfile', 'Brewfile', 'Justfile', 'CMakeLists.txt']);

const fileLike = (path: string): boolean => {
  const slash = path.lastIndexOf('/');
  const name = path.slice(slash + 1);
  if (name === '' || name === '.' || name === '..') return false;
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return KNOWN_NAMES.has(name); // no extension: only well-known names (Makefile:12, src/Dockerfile:3)
  const ext = name.slice(dot + 1);
  if (ext.length > 10 || !/^[A-Za-z][A-Za-z0-9_+-]*$/.test(ext)) return false;
  return slash !== -1 || KNOWN_EXT.has(ext.toLowerCase());
};

const findPaths = (t: string, limit: number, max: number, taken: readonly Link[]): PathLink[] => {
  const out: PathLink[] = [];
  let from = 0;
  let ti = 0; // index into `taken` (sorted, non-overlapping)
  while (out.length < max) {
    const c = t.indexOf(':', from);
    if (c === -1 || c >= limit) break;
    from = c + 1;
    if (!isDigit(t.charCodeAt(c + 1))) continue;
    while (ti < taken.length && taken[ti]!.end <= c) ti++;
    const inUrl = taken[ti];
    if (inUrl && inUrl.start <= c) { from = Math.max(from, inUrl.end); continue; }
    // walk back over path characters (never across a ':'), at most MAX_PATH of them
    let st = c;
    while (st > 0 && c - st < MAX_PATH && isPathChar(t, st - 1)) st--;
    if (c - st >= MAX_PATH) continue;
    while (st < c && !(isAlnum(t.charCodeAt(st)) || t[st] === '.' || t[st] === '/' || t[st] === '~' || t[st] === '_' || t[st] === '@' || t.charCodeAt(st) >= 0x80)) st++; // "-x.ts", "%x"
    if (st >= c) continue;
    if (st > 0 && t[st - 1] === '\\') continue; // the tail of a Windows path (C:\\dir\\a.ts:3)
    if (st >= 2 && t[st - 1] === ':' && /[A-Za-z]/.test(t[st - 2]!) && (st < 3 || !isPathChar(t, st - 3))) continue; // "C:/dir/a.ts:3": a Windows drive, not handled
    const path = t.slice(st, c);
    if (!fileLike(path)) continue;
    let e = c + 1;
    let n = 0;
    while (e < t.length && n < 7 && isDigit(t.charCodeAt(e))) { e++; n++; }
    if (n === 0 || (n >= 7 && isDigit(t.charCodeAt(e)))) continue;
    const line = Number(t.slice(c + 1, e));
    let col: number | null = null;
    if (t[e] === ':' && isDigit(t.charCodeAt(e + 1))) {
      let f = e + 1;
      let m = 0;
      while (f < t.length && m < 7 && isDigit(t.charCodeAt(f))) { f++; m++; }
      if (!(m >= 7 && isDigit(t.charCodeAt(f)))) { col = Number(t.slice(e + 1, f)); e = f; }
    }
    const nx = t.charCodeAt(e);
    if (e < t.length && (isAlnum(nx) || nx === 0x5f || (nx === 0x2e && isDigit(t.charCodeAt(e + 1))))) continue; // "a.ts:12abc", "a.py:1.5"
    if (taken.some((l) => l.start < e && l.end > st)) continue; // overlaps a URL
    out.push({ kind: 'path', start: st, end: e, path, line, col });
    from = e;
  }
  return out;
};

/** The links in one line of text, sorted by position, without overlaps. */
export const findLinks = (text: string, max = MAX_LINKS_PER_LINE): Link[] => {
  if (text.length < 5) return [];
  const limit = Math.min(text.length, MAX_LINE_SCAN);
  const urls = text.includes('://') ? findUrls(text, limit, max) : [];
  const paths = findPaths(text, limit, max, urls);
  if (!paths.length) return urls;
  if (!urls.length) return paths;
  return [...urls, ...paths].sort((a, b) => a.start - b.start).slice(0, max);
};
