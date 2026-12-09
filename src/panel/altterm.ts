// A full-screen program (vim, less, htop, claude…) inside a block, drawn by xterm.js. xterm.js is bundled into the panel by esbuild (see
// scripts/build.mjs): no CDN, no network, nothing fetched at run time.
//
//   service  --(raw bytes, GET /raw?from=)-->  this file  --> xterm.js          the screen
//   keys / paste / IME  -->  xterm.js onData  -->  this file  --(POST /input)-->  the program's pty
//   the box's size  -->  FitAddon  -->  this file  --(POST /resize, this session only)-->  TIOCSWINSZ -> SIGWINCH
//
// One AltTerm per block that is in the alternate screen. It is told when there is more to read (`poke`: an event from the service, or the poll), reads
// everything after the offset it holds, and starts over when the service says the part it wanted is gone (`reset`). Typing is sent in order, in pieces
// of at most 16 KB, one request at a time. Nothing in here runs a command, and nothing is built from HTML: the screen is xterm's own DOM.

import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type ITheme } from '@xterm/xterm';

import { pieces } from '../core/altscreen.ts';
import { createFeed, isAutoReply, type FeedAnswer } from './altfeed.ts';

export type RawAnswer = FeedAnswer & { id: number | null; more: boolean; cols: number; rows: number };

export type AltTermDeps = {
  /** the box the terminal lives in (already in the document; its height is set by the caller) */
  box: HTMLElement;
  /** what came after `from`, from the entry `gen` (null: not known yet) */
  pull: (from: number, gen: number | null) => Promise<RawAnswer | null>;
  /** keys and pastes, in order; resolves false when the service did not take them */
  send: (data: string) => Promise<boolean>;
  /** the terminal's size changed: tell the pty (this session only) */
  resize: (cols: number, rows: number) => void;
};

export type AltTerm = {
  /** more output may be waiting */
  poke: () => void;
  /** the box changed size (or was shown again): fit the terminal to it */
  refit: () => void;
  focus: () => void;
  hasFocus: () => boolean;
  dispose: () => void;
  size: () => { cols: number; rows: number };
};

const SEND_PIECE = 16_384; // (the service takes at most 65 536 characters per /input)
const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** The colors of the panel (its CSS variables: the 16 ANSI colors, background, text) for xterm. Read again whenever the box is fitted, so a theme change is picked up. */
export const themeFromPage = (): ITheme => {
  const a = (n: number, d: string) => css(`--a${n}`, d);
  return {
    background: css('--oc-bg', '#1a1b26'), foreground: css('--oc-fg', '#c0caf5'), cursor: css('--oc-fg', '#c0caf5'), cursorAccent: css('--oc-bg', '#1a1b26'),
    selectionBackground: css('--oc-selection', 'rgba(122,162,247,.35)'), selectionForeground: undefined,
    black: a(0, '#4c566a'), red: a(1, '#f7768e'), green: a(2, '#9ece6a'), yellow: a(3, '#e0af68'), blue: a(4, '#7aa2f7'), magenta: a(5, '#bb9af7'), cyan: a(6, '#7dcfff'), white: a(7, '#c0caf5'),
    brightBlack: a(8, '#697098'), brightRed: a(9, '#ff899d'), brightGreen: a(10, '#a9e36f'), brightYellow: a(11, '#faba4a'), brightBlue: a(12, '#8db0ff'), brightMagenta: a(13, '#c7a9ff'),
    brightCyan: a(14, '#a4daff'), brightWhite: a(15, '#e6ebff'),
  };
};

export const createAltTerm = (d: AltTermDeps): AltTerm => {
  const term = new Terminal({
    cols: 100, rows: 30, scrollback: 0, cursorBlink: true, allowProposedApi: false, convertEol: false,
    fontFamily: css('--oc-mono', 'ui-monospace, Menlo, Consolas, monospace'), fontSize: 13, lineHeight: 1.15,
    theme: themeFromPage(), macOptionIsMeta: false, rightClickSelectsWord: false, screenReaderMode: false,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(d.box);

  // What is written, and which of the terminal's answers may go back (a replay is never answered twice). On every NEW screen (first answer, a new generation: the program left and
  // came back, or a reset) the terminal says its size again, even if it did not change: the service's pty may have gone back to the shared size in between (less -> v -> vim).
  const feed = createFeed(term, () => { if (lastCols > 0) d.resize(term.cols, term.rows); });
  let disposed = false;
  let offset = 0;
  let running = false;
  let again = false;
  let lastCols = 0;
  let lastRows = 0;
  let fitTimer: ReturnType<typeof setTimeout> | undefined;

  const pull = async () => {
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        for (;;) {
          const r = await d.pull(offset, feed.gen()).catch(() => null);
          if (disposed || !r || !r.active) break;
          offset = feed.apply(r); // (a reset, a new entry into the alternate screen, or a replay is handled inside: see altfeed.ts)
          if (!r.more) break;
        }
      } while (again && !disposed);
    } finally { running = false; }
  };

  // Keys and pastes (xterm already turns a paste into bracketed paste when the program asked for it, and IME into the composed text), in order.
  let queue = '';
  let sending = false;
  const flush = async () => {
    if (sending) return;
    sending = true;
    try {
      while (queue && !disposed) {
        const [part] = pieces(queue, SEND_PIECE);
        queue = queue.slice(part!.length);
        await d.send(part!).catch(() => false);
      }
    } finally { sending = false; }
  };
  // The terminal answers the program's queries (device attributes, cursor position…) by emitting them as typed input. While a REPLAY is being written those are old
  // questions that were already answered: the answer is dropped (altfeed.ts), or it would arrive as keys.
  // Only the AUTOMATIC answers are dropped then: a key the user types in that short window still goes.
  const dataSub = term.onData((s) => { if (!feed.accepting() && isAutoReply(s)) return; queue += s; void flush(); });

  // What xterm must leave to the browser: copy / paste / select-all with ⌘ (Mac) or Ctrl+Shift (Linux, Windows). Everything else, Ctrl-C and Esc included, goes to the program.
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true;
    if (e.metaKey) return false; // ⌘C ⌘V ⌘A ⌘F … belong to the browser / the app, never the program (it has no ⌘ key)
    if (e.ctrlKey && e.shiftKey && (e.key === 'C' || e.key === 'V' || e.key === 'c' || e.key === 'v')) return false;
    return true;
  });

  const doFit = () => {
    if (disposed) return;
    const t = themeFromPage();
    if (term.options.theme?.background !== t.background || term.options.theme?.foreground !== t.foreground) term.options.theme = t;
    const p = fit.proposeDimensions();
    if (!p || !Number.isFinite(p.cols) || !Number.isFinite(p.rows) || p.cols < 2 || p.rows < 2) return; // hidden (a tab that is not shown): keep what we have
    if (p.cols !== term.cols || p.rows !== term.rows) term.resize(p.cols, p.rows);
    d.box.dataset.size = `${term.cols}x${term.rows}`; // (what the terminal measured: for the tests and the preview)
    if (p.cols !== lastCols || p.rows !== lastRows) { lastCols = p.cols; lastRows = p.rows; d.resize(p.cols, p.rows); }
  };
  const refit = () => { clearTimeout(fitTimer); fitTimer = setTimeout(doFit, 60); }; // (a timer, not requestAnimationFrame: it does not run in a hidden tab)
  const ro = new ResizeObserver(refit);
  ro.observe(d.box);
  d.box.addEventListener('mousedown', () => term.focus());

  doFit(); // before anything is drawn: the pty gets the terminal's size first (the program redraws on the SIGWINCH)
  void pull();

  return {
    poke: () => { void pull(); },
    refit,
    focus: () => term.focus(),
    hasFocus: () => d.box.contains(document.activeElement),
    size: () => ({ cols: term.cols, rows: term.rows }),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(fitTimer);
      ro.disconnect();
      dataSub.dispose();
      term.dispose();
      d.box.replaceChildren();
    },
  };
};
