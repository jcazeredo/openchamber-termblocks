// Turns terminal output into lines of styled text. No DOM: it only produces data and
// HTML strings, so it is testable in node. Not a full terminal: it handles what
// command output uses (colors, \r progress bars, erase-line, a few cursor moves);
// full-screen programs are kept out upstream.

import { findLinks, MAX_LINKS_PER_BLOCK, MAX_LINKS_PER_LINE, type Link } from './links.ts';

type Style = { fg: string; bg: string; b: boolean; d: boolean; i: boolean; u: boolean; inv: boolean; s: boolean };
type Run = { t: string; s: number };
type Line = { runs: Run[]; len: number };

const BASE: Style = { fg: '', bg: '', b: false, d: false, i: false, u: false, inv: false, s: false };
const hex = (n: number) => n.toString(16).padStart(2, '0');
const color256 = (n: number): string => {
  if (n < 16) return `var(--a${n})`;
  if (n >= 232) { const v = 8 + (n - 232) * 10; return `#${hex(v)}${hex(v)}${hex(v)}`; }
  const k = n - 16;
  const lv = (x: number) => (x === 0 ? 0 : 55 + x * 40);
  return `#${hex(lv(Math.floor(k / 36)))}${hex(lv(Math.floor(k / 6) % 6))}${hex(lv(k % 6))}`;
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export class AnsiView {
  lines: Line[] = [{ runs: [], len: 0 }];
  dirty = new Set<number>();
  /** The first line whose text changed since the filter last looked (Infinity: none). Kept apart from `dirty`, which the drawing code empties. */
  touchedFrom = Number.POSITIVE_INFINITY;
  private row = 0;
  private col = 0;
  private cur: Style = { ...BASE };
  private styles: Style[] = [{ ...BASE }];
  private styleKey = new Map<string, number>([[JSON.stringify(BASE), 0]]);
  private curId = 0;
  private rest = ''; // an escape sequence cut by the end of a chunk
  private linkCount = new Map<number, number>(); // links shown per line (for the per-block limit)
  private linkTotal = 0;

  private id(): number {
    const key = JSON.stringify(this.cur);
    let n = this.styleKey.get(key);
    if (n === undefined) { n = this.styles.length; this.styles.push({ ...this.cur }); this.styleKey.set(key, n); }
    return n;
  }

  private line(): Line {
    while (this.lines.length <= this.row) this.lines.push({ runs: [], len: 0 });
    return this.lines[this.row]!;
  }

  private put(text: string) {
    if (!text) return;
    const ln = this.line();
    this.dirty.add(this.row);
    if (this.row < this.touchedFrom) this.touchedFrom = this.row;
    if (this.col > ln.len) { ln.runs.push({ t: ' '.repeat(this.col - ln.len), s: 0 }); ln.len = this.col; }
    if (this.col === ln.len) { // the common case: append
      const last = ln.runs[ln.runs.length - 1];
      if (last && last.s === this.curId) last.t += text; else ln.runs.push({ t: text, s: this.curId });
      ln.len += text.length;
      this.col += text.length;
      return;
    }
    // overwrite in the middle (\r then shorter text, progress bars)
    const before = this.slice(ln, 0, this.col);
    const after = this.slice(ln, this.col + text.length, ln.len);
    ln.runs = [...before, { t: text, s: this.curId }, ...after];
    ln.len = Math.max(ln.len, this.col + text.length);
    this.col += text.length;
  }

  private slice(ln: Line, from: number, to: number): Run[] {
    const out: Run[] = [];
    let pos = 0;
    for (const r of ln.runs) {
      const a = Math.max(from, pos);
      const b = Math.min(to, pos + r.t.length);
      if (b > a) out.push({ t: r.t.slice(a - pos, b - pos), s: r.s });
      pos += r.t.length;
      if (pos >= to) break;
    }
    return out;
  }

  private eraseLine(mode: number) {
    const ln = this.line();
    this.dirty.add(this.row);
    if (this.row < this.touchedFrom) this.touchedFrom = this.row;
    if (mode === 2) { ln.runs = []; ln.len = 0; return; }
    if (mode === 1) { ln.runs = [{ t: ' '.repeat(Math.min(this.col + 1, ln.len)), s: 0 }, ...this.slice(ln, this.col + 1, ln.len)]; return; }
    ln.runs = this.slice(ln, 0, this.col);
    ln.len = Math.min(ln.len, this.col);
  }

  private sgr(params: number[]) {
    const p = params.length ? params : [0];
    for (let i = 0; i < p.length; i++) {
      const n = p[i]!;
      if (n === 0) this.cur = { ...BASE };
      else if (n === 1) this.cur.b = true;
      else if (n === 2) this.cur.d = true;
      else if (n === 3) this.cur.i = true;
      else if (n === 4) this.cur.u = true;
      else if (n === 7) this.cur.inv = true;
      else if (n === 9) this.cur.s = true;
      else if (n === 22) { this.cur.b = false; this.cur.d = false; }
      else if (n === 23) this.cur.i = false;
      else if (n === 24) this.cur.u = false;
      else if (n === 27) this.cur.inv = false;
      else if (n === 29) this.cur.s = false;
      else if (n >= 30 && n <= 37) this.cur.fg = `var(--a${n - 30})`;
      else if (n >= 90 && n <= 97) this.cur.fg = `var(--a${n - 90 + 8})`;
      else if (n >= 40 && n <= 47) this.cur.bg = `var(--a${n - 40})`;
      else if (n >= 100 && n <= 107) this.cur.bg = `var(--a${n - 100 + 8})`;
      else if (n === 39) this.cur.fg = '';
      else if (n === 49) this.cur.bg = '';
      else if (n === 38 || n === 48) {
        const key = n === 38 ? 'fg' : 'bg';
        if (p[i + 1] === 5 && p[i + 2] !== undefined) { this.cur[key] = color256(p[i + 2]!); i += 2; }
        else if (p[i + 1] === 2 && p[i + 4] !== undefined) { this.cur[key] = `#${hex(p[i + 2]! & 255)}${hex(p[i + 3]! & 255)}${hex(p[i + 4]! & 255)}`; i += 4; }
      }
    }
    this.curId = this.id();
  }

  private csi(params: string, final: string) {
    const nums = params.replace(/^[?>!]/, '').split(';').map((x) => (x === '' ? NaN : Number(x)));
    const n1 = Number.isFinite(nums[0]!) ? nums[0]! : 1;
    switch (final) {
      case 'm': this.sgr(nums.map((x) => (Number.isFinite(x) ? x : 0))); break;
      case 'K': this.eraseLine(Number.isFinite(nums[0]!) ? nums[0]! : 0); break;
      case 'G': this.col = Math.max(0, n1 - 1); break;
      case 'C': this.col += n1; break;
      case 'D': this.col = Math.max(0, this.col - n1); break;
      case 'A': this.row = Math.max(0, this.row - n1); break;
      case 'B': this.row += n1; break;
      default: break; // everything else (modes, clears, scroll regions) is ignored
    }
  }

  feed(chunk: string) {
    const s = this.rest + chunk;
    this.rest = '';
    const ctl = /[\x00-\x1f\x7f]/g;
    let i = 0;
    while (i < s.length) {
      ctl.lastIndex = i;
      const m = ctl.exec(s);
      const next = m ? m.index : s.length;
      if (next > i) this.put(s.slice(i, next));
      if (!m) break;
      const c = s[next]!;
      i = next + 1;
      if (c === '\n') { this.row++; this.col = 0; this.line(); this.dirty.add(this.row); }
      else if (c === '\r') this.col = 0;
      else if (c === '\b') this.col = Math.max(0, this.col - 1);
      else if (c === '\t') this.put(' '.repeat(8 - (this.col % 8)));
      else if (c === '\x1b') {
        if (i >= s.length) { this.rest = s.slice(next); break; }
        const k = s[i]!;
        if (k === '[') {
          const f = /[\x40-\x7e]/.exec(s.slice(i + 1));
          if (!f) { this.rest = s.slice(next); break; }
          this.csi(s.slice(i + 1, i + 1 + f.index), f[0]);
          i += f.index + 2;
        } else if (k === ']') {
          const e = /\x07|\x1b\\/.exec(s.slice(i + 1));
          if (!e) { this.rest = s.slice(next); break; }
          i += 1 + e.index + e[0].length;
        } else if (k === '(' || k === ')') {
          if (i + 1 >= s.length) { this.rest = s.slice(next); break; }
          i += 2;
        } else i += 1;
      }
      // other control characters (BEL, NUL, ...) are dropped
    }
  }

  /** Plain text, no styles: what "copy output" puts on the clipboard. */
  text(): string {
    const rows = this.lines.map((l) => l.runs.map((r) => r.t).join('').replace(/\s+$/, ''));
    while (rows.length && rows[rows.length - 1] === '') rows.pop();
    return rows.join('\n');
  }

  /** Plain text of one line (for the folded preview; no join of the whole output). */
  lineText(i: number): string {
    return this.lines[i]?.runs.map((r) => r.t).join('') ?? '';
  }

  lineCount(): number {
    let n = this.lines.length;
    while (n > 0 && this.lines[n - 1]!.len === 0) n--;
    return n;
  }

  /** Links in line i (see core/links.ts), within what this block may still show: at most MAX_LINKS_PER_LINE a line and MAX_LINKS_PER_BLOCK in all. */
  private linksFor(i: number, text: string): Link[] {
    const before = this.linkCount.get(i) ?? 0;
    if (text.length < 5 || (text.indexOf('://') === -1 && !/:\d/.test(text))) { if (before) { this.linkTotal -= before; this.linkCount.delete(i); } return []; }
    const room = MAX_LINKS_PER_BLOCK - (this.linkTotal - before);
    const found = room > 0 ? findLinks(text, Math.min(MAX_LINKS_PER_LINE, room)) : [];
    this.linkTotal += found.length - before;
    if (found.length) this.linkCount.set(i, found.length); else this.linkCount.delete(i);
    return found;
  }

  private runHtml(r: Run, text: string): string {
    const st = this.styles[r.s]!;
    if (r.s === 0) return esc(text);
    let fg = st.fg;
    let bg = st.bg;
    if (st.inv) { const x = fg || 'var(--oc-fg)'; fg = bg || 'var(--oc-bg)'; bg = x; }
    const css = [
      fg && `color:${fg}`, bg && `background:${bg}`, st.b && 'font-weight:700', st.d && 'opacity:.6',
      st.i && 'font-style:italic', (st.u || st.s) && `text-decoration:${[st.u && 'underline', st.s && 'line-through'].filter(Boolean).join(' ')}`,
    ].filter(Boolean).join(';');
    return css ? `<span style="${css}">${esc(text)}</span>` : esc(text);
  }

  /**
   * HTML for one line; styles are inline so the palette follows the theme variables. A URL or a `file:line` path becomes
   * `<span class="lk u|p" data-s=".." data-e="..">`: the ONLY things in those attributes are the two offsets (numbers) of the link in the
   * line's text; everything the program printed is text, escaped as before. The link's target is looked up again from the text at click time.
   */
  lineHtml(i: number): string {
    const ln = this.lines[i];
    if (!ln || ln.len === 0) return '\u200b';
    const links = ln.runs.length ? this.linksFor(i, ln.runs.length === 1 ? ln.runs[0]!.t : ln.runs.map((r) => r.t).join('')) : [];
    if (!links.length) return ln.runs.map((r) => this.runHtml(r, r.t)).join('');
    const out: string[] = [];
    let pos = 0;
    let li = 0;
    for (const r of ln.runs) {
      const rs = pos;
      const re = pos + r.t.length;
      let cut = rs;
      while (cut < re) {
        while (li < links.length && links[li]!.end <= cut) li++;
        const l = links[li];
        if (!l || l.start >= re) { out.push(this.runHtml(r, r.t.slice(cut - rs))); break; }
        if (l.start > cut) { out.push(this.runHtml(r, r.t.slice(cut - rs, l.start - rs))); cut = l.start; }
        const e = Math.min(re, l.end);
        out.push(`<span class="lk ${l.kind === 'url' ? 'u' : 'p'}" data-s="${l.start | 0}" data-e="${l.end | 0}">${this.runHtml(r, r.t.slice(cut - rs, e - rs))}</span>`);
        cut = e;
      }
      pos = re;
    }
    return out.join('');
  }
}
