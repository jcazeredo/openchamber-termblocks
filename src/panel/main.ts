import { connectHost, type HostReadyContext } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';

import { AnsiView } from '../core/ansi.ts';
import { buildChatMessage, canExplain } from '../core/compose.ts';
import { commandsNewestFirst, dedupeHistory } from '../core/suggest.ts';
import { attachCompletionUi, type CompletionUi } from './compui.ts';
import { attachHistoryUi, type HistoryUi } from './histui.ts';
import type { CompleteResult } from '../core/complete.ts';
import { findLinks, pathText, safeHttpUrl } from '../core/links.ts';
import { COMPACT_KEY, insertBefore, parseCompact, parsePins, PINS_KEY, pinSection, prunePins, serializeCompact, serializePins } from '../core/pins.ts';
import type { Hit, SearchResult } from '../core/search.ts';
import { attachBlockFilter, type BlockFilter } from './filterui.ts';
import { attachPaneSearch, type PaneSearch } from './searchui.ts';
import { attachSavedUi, type SavedUi } from './savedui.ts';
import { createAltTerm, type AltTerm, type RawAnswer } from './altterm.ts';
import { createSavedClient, type SavedState } from './savedclient.ts';
import { checkValue, fillDefaults, findPlaceholders, stepPlaceholder, toEditorText, valueMessage } from '../core/params.ts';
import { buildMarkdown } from '../core/markdown.ts';
import { branchLabel, gitTitle, type GitAnswer } from '../core/gitstatus.ts';
import { createNotifier, defaultNotifyPrefs, parseNotifyPrefs, serializeNotifyPrefs, type Finished, type NotifyPrefs } from '../core/notify.ts';
import {
  type AutoCollapse, createPendingToggle, DEFAULT_AUTO, FOLD_KEY, linesLabel, normalizeAuto, parseFoldAll, type PendingToggle,
  previewFromLines, serializeFoldAll, shouldAutoCollapse, toggleDecision,
} from '../core/collapse.ts';
import {
  afterClose, clampRatio, DIVIDER_PX, effectiveOrientation, emptyLayout, focusedSession, isSplit, type Layout, nudgeRatio, type Orientation,
  parseLayout, ratioFromDrag, reconcile, sameLayout, serializeLayout, showSession, splitLayout, splitPick, unsplit,
} from '../core/layout.ts';
import { autoName, MAX_SESSIONS, needsReattach, normalizeName, parseTabs, serializeTabs, tabState } from '../core/sessions.ts';

const host = connectHost();
const app = document.querySelector('#app') as HTMLElement;

// ---- types & state ----------------------------------------------------------
//
// Everything that belongs to ONE shell lives in its Tab (blocks, selection, scroll, fold state, its list element). Functions
// take the tab (or a block, which knows its tab) as an argument. What each pane shows is the pure `layout`; only the UI
// handlers (bar buttons, keyboard shortcuts) ask for focusedPane()/focusedTab(), and an editor always acts on ITS pane's tab.

type Meta = {
  id: number; cmd: string; cwd: string; state: 'pending' | 'running' | 'done'; exit: number | null;
  startedAt: number; endedAt: number | null; len: number; truncated: boolean; fullscreen: boolean;
  alt?: boolean; // it is in the alternate screen right now (vim, less, htop…): the block shows a terminal
  interrupted?: boolean; // it was running when the service stopped; restored from disk as finished (exit 130)
  aborted?: boolean; // closed because its shell was restarted or ended (never announced as "a command finished")
};
type VB = {
  tab: Tab;
  meta: Meta; view: AnsiView; have: number; pulling: boolean; again: boolean;
  el: HTMLElement; headCmd: HTMLElement; dur: HTMLElement; pill: HTMLElement; sub: HTMLElement;
  altBox: HTMLElement; alt: AltTerm | null; // the full-screen terminal (xterm.js) while the program is in the alternate screen
  out: HTMLElement; more: HTMLElement; lines: HTMLElement; note: HTMLElement; actions: HTMLElement;
  base: number; expanded: boolean; // expanded = "show all earlier lines" (not the fold state)
  collapsed: boolean; fresh: boolean; // fresh = created after the tab's first snapshot, so auto-collapse may apply when it ends
  pending: PendingToggle; // a click on the command text waits here for a possible double-click
  foldBtn: HTMLButtonElement; prev: HTMLElement; cnt: HTMLElement; subrow: HTMLElement; head: HTMLElement;
  explain: HTMLButtonElement; // "Explain error": only on a block that failed
  flt: BlockFilter; // this block's own filter (its bar, the matching lines)
  hits: HTMLElement; // "N matches" of the pane's search, in the header
  star: HTMLButtonElement; // pinned mark in the header; clicking it unpins
  pinBtn: HTMLButtonElement; // the star button of the actions
};
type Snap = {
  sessionId: string; boot?: number; shell: 'zsh' | 'bash'; shells?: string[]; state: 'none' | 'starting' | 'ready' | 'dead'; error: string; cwd: string; busy: boolean;
  blocks: (Meta & { out?: string })[]; diag: Record<string, unknown>;
};
type All = { boot: number; store?: number; restore?: { persistence: boolean; restored: number; ignored: number; newlyIgnored?: number; bad: number; interrupted: number }; max: number; initial: string | null; sessions: Snap[]; sessionId?: string; closed?: string; created?: string | null };
type Tab = {
  id: string;
  blocks: Map<number, VB>;
  order: number[];
  snap: Snap | null;
  selected: number | null;
  stick: boolean;
  initialDone: boolean; // the first snapshot was applied; blocks created later are "fresh"
  pins: Set<number>; // ids of the blocks pinned to the top; saved in host.storage (core/pins.ts)
  pinEl: HTMLElement; // the section at the top of `list` where pinned blocks live
  fold: Map<number, boolean>; // true = collapsed. Only what the user (or auto-collapse) decided is kept; the rest is open
  list: HTMLElement; // this tab's block list (shown only while the tab is the visible one)
  btn: HTMLElement; label: HTMLElement; stat: HTMLElement;
  draft: string; // what was typed in the editor when the tab left its pane
  scrollTop: number; // where the list was scrolled when it left its pane (a list that is moved loses its position)
};
// One pane = one session shown with its own list and its own editor. There are two, the second one only exists while split.
// Which session a pane shows lives in `layout` (pure, see core/layout.ts); a Pane only owns DOM and the editor's history.
type Pane = {
  idx: number;
  el: HTMLElement; phead: HTMLElement; banner: HTMLElement; bannerMsg: HTMLElement; host: HTMLElement;
  ctx: HTMLElement; box: HTMLElement; ta: HTMLTextAreaElement; go: HTMLButtonElement;
  hIdx: number; hDraft: string; // ↑ history position and the text being typed when it started
  hui: HistoryUi; // ghost suggestion and Ctrl-R of this pane's editor
  cui: CompletionUi; // Tab completion menu of this pane's editor
  searchTab: string | null; // the tab its search results are about
  sui: PaneSearch; // this pane's "find in blocks" bar
  sp: SavedUi; // this pane's palette of saved commands (and its save form)
  slots: { names: Set<string>; tabId: string } | null; // a saved command with {{parameters}} was put in the editor: the ones still to fill in (see insertSaved)
  phl: HTMLElement; // behind the editor's text: the placeholders in view
  slotHint: HTMLElement;
  marked: Set<VB>; // blocks currently marked as having matches
  curHit: HTMLElement | null; // the line of the current match
  gitEl: HTMLElement; // the branch / state line above the editor (only shown inside a repository)
  ctxMin: number; // height reserved for the strip above the editor once the git line was shown in this pane
  gitKey: string; // session + folder the line was last asked for ('' = none)
  gitSeq: number; // a newer ask makes older answers worthless
  gitTimer: ReturnType<typeof setTimeout> | undefined;
};

const WINDOW = 2000; // lines kept in the DOM per block; the rest is one click away
const tabs = new Map<string, Tab>(); // insertion order = tab order (the service's order)
let layout: Layout = emptyLayout(); // which session each pane shows, which pane has the focus, how they are arranged
let layoutStored: unknown;
let panesEl: HTMLElement;
let stash: HTMLElement; // lists of sessions that are not shown in any pane wait here
let divider: HTMLElement;
const paneEls: Pane[] = [];
let initialId: string | null = null; // the session that follows the project directory
let maxSessions = MAX_SESSIONS;
let directory: string | null = null;
let history: string[] = []; // the commands submitted from this panel (host.storage 'history'): what ↑ walks through

// ---- end-of-command notices and the git line ----------------------------------------------------------------------------
// Settings (host.storage 'notify1' / 'git1'). The panel is the only place that can raise a toast or a badge (`host.toast`, `host.setBadge`;
// the service cannot). The SDK has no "panel is visible" signal, so "in view" is `document.visibilityState` + `document.hasFocus()` of this frame.
let notifyPrefs: NotifyPrefs = defaultNotifyPrefs();
let gitOn = true;
const notifier = createNotifier({
  toast: (n) => { try { void Promise.resolve((host as { toast?: (r: unknown) => Promise<void> }).toast?.({ kind: n.kind, message: n.message })).catch(() => undefined); } catch { /* an older host without toast */ } },
  badge: (c) => { try { void Promise.resolve((host as { setBadge?: (c: number | null) => Promise<void> }).setBadge?.(c)).catch(() => undefined); } catch { /* an older host without badges */ } },
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});
const panelInView = () => document.visibilityState === 'visible' && document.hasFocus();
const shownSessions = (): Set<string> => new Set(layout.panes);
/** The owner is looking at the panel: what finished in the tabs that are on screen is seen. */
const markSeen = () => { if (panelInView()) notifier.seen(shownSessions()); };
const announce = (tab: Tab, m: Meta) => {
  const f: Finished = { sessionId: tab.id, blockId: m.id, cmd: m.cmd, exit: m.exit, startedAt: m.startedAt, endedAt: m.endedAt, interrupted: m.interrupted === true, aborted: m.aborted === true };
  notifier.finished(f, notifyPrefs, panelInView() && layout.panes.includes(tab.id));
};

// ---- history for Ctrl-R and the ghost suggestion ----------------------------------------------------------------------
// The commands of the blocks of ALL tabs (also the ones restored from disk), newest first, then `history` above, then (only if
// the owner turned it on) the shell's own history file, read by the service, read only. Exact duplicates keep their first place.
// ↑ still walks `history` only, as before. Nothing here is sent anywhere or logged.
type HistFile = { enabled: boolean; status: 'off' | 'loading' | 'ok' | 'unavailable'; reason: string; source: string; entries: string[]; truncated: boolean; at: number };
let histfile: HistFile = { enabled: false, status: 'off', reason: '', source: '', entries: [], truncated: false, at: 0 };
let histRev = 0;
let histCache: { rev: number; list: string[] } | null = null;
const touchHistory = () => { histRev++; };
const allHistory = (): string[] => {
  if (histCache && histCache.rev === histRev) return histCache.list;
  const blocks = [...tabs.values()].flatMap((t) => [...t.blocks.values()].map((b) => ({ cmd: b.meta.cmd, startedAt: b.meta.startedAt })));
  const list = dedupeHistory(commandsNewestFirst(blocks), history, histfile.enabled && histfile.status === 'ok' ? histfile.entries : []);
  histCache = { rev: histRev, list };
  return list;
};
let events = 0;
let polls = 0;
let lastEvent = 0;
let lastPoll = 0;
let clipMethod = 'none yet';
let showDiag = false;
let attached = false;
// `boot` identifies the saved state the ids belong to: the service's `store` (it stays the same across restarts while the state is
// restored from disk), else its `boot`. The panel's own saved UI state (tab names, layout, folds) is keyed on it.
let boot: number | null = null;
let run: number | null = null; // the service's `boot`: which run of the service we are talking to (it changes on every restart)
let bootKnown = false;
let auto: AutoCollapse = DEFAULT_AUTO;
// Read from host.storage before the first snapshot; applied once the service's boot id is known.
let foldStored: unknown;
let pinsStored: unknown;
let tabsStored: unknown;
let savedFolds = new Map<string, Map<number, boolean>>();
let savedPins = new Map<string, Set<number>>();
let compact = false; // compact mode (host.storage 'compact1')
const names = new Map<string, string>(); // names typed by the user, per session id (the others show their folder)
let wantedActive: string | null = null;

// The only places that say "the current session": the focused pane. Everything else gets the tab or pane as an argument.
const focusedPane = (): Pane => paneEls[Math.min(layout.focused, paneEls.length - 1)]!;
const tabOf = (pane: Pane): Tab | undefined => { const sid = layout.panes[pane.idx]; return sid === undefined ? undefined : tabs.get(sid); };
const focusedTab = (): Tab | undefined => tabOf(focusedPane());
const paneFor = (sid: string): Pane | undefined => { const i = layout.panes.indexOf(sid); return i < 0 ? undefined : paneEls[i]; };

// ---- tiny dom helpers -------------------------------------------------------

const ICON: Record<string, string> = {
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  output: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  both: '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  replay: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>',
  enter: '<path d="M9 10 4 15l5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  foldall: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
  unfoldall: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  dup: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  splitr: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  splitb: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4-2v-4L3 5z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  markdown: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M6 15V9l2.5 3L11 9v6M15 9v5m0 0-2-2m2 2 2-2"/>',
  unsplit: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 9 6 6M15 9l-6 6"/>',
};
const icon = (n: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html?: string) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
};
const tbtn = (ic: string, title: string, onClick: (b: HTMLButtonElement) => void) => {
  const b = el('button', 'tbtn', icon(ic));
  b.title = title;
  b.setAttribute('aria-label', title);
  b.type = 'button';
  b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor focused
  b.addEventListener('click', () => onClick(b));
  return b;
};
const flash = (b: HTMLButtonElement, ic: string) => {
  const old = b.innerHTML;
  b.innerHTML = icon('check');
  b.classList.add('done');
  setTimeout(() => { b.innerHTML = old; b.classList.remove('done'); }, 1100);
  void ic;
};
const short = (p: string) => p.replace(/^\/(?:Users|home)\/[^/]+/, '~');
const tail = (p: string) => { const parts = p.split('/').filter(Boolean); return p.length > 26 && parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : p; };
const fmt = (ms: number) => (ms < 1000 ? `${ms}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`);

// ---- service calls ----------------------------------------------------------

const call = async <T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: T }> => {
  const r = await host.serviceRequest({ method, path, ...(body === undefined ? {} : { body: JSON.stringify(body) }) } as never);
  let json: any = null;
  try { json = JSON.parse(r.body); } catch { /* not json */ }
  return { status: r.status, json };
};

// ---- saved commands -----------------------------------------------------------------------------------------
// The list is the service's (shared by every pane and tab); each pane has its own palette. Choosing one only puts text in the editor.

const savedState: SavedState = { commands: [], persistent: false, loaded: false, bad: 0, error: null };
const renderSaved = () => { for (const p of paneEls) p.sp?.refresh(); };
// (the calls have a time limit: see savedclient.ts)
const savedClient = createSavedClient({ call, state: savedState, toast, changed: renderSaved });
const loadSaved = savedClient.load;
const saveSaved = savedClient.save;
const deleteSaved = savedClient.del;
const suggestName = (cmd: string) => { const one = cmd.split('\n')[0]!.replace(/\s+/g, ' ').trim(); return one.length > 40 ? `${one.slice(0, 39)}…` : one; };

/** Tab completion: asks the service what completes `line` at `cursor` in that session. Never waits more than ~1.2 s (the service itself
 *  answers within ~0.4 s); any failure is just "nothing to offer". */
const requestComplete = async (sessionId: string, line: string, cursor: number): Promise<CompleteResult | null> => {
  try {
    const r = await Promise.race([
      call<CompleteResult>('POST', '/complete', { sessionId, line, cursor }),
      new Promise<null>((res) => setTimeout(() => res(null), 1200)),
    ]);
    return r && r.status === 200 && r.json && Array.isArray(r.json.items) ? r.json : null;
  } catch { return null; }
};

// ---- toast & clipboard ------------------------------------------------------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
const toast = (text: string, ms = 1700) => {
  const t = document.querySelector('.toast') as HTMLElement;
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
};

const LIMIT = 32000; // the host clipboard call takes at most this many characters
const copyText = async (text: string, what: string): Promise<boolean> => {
  let method = '';
  let body = text;
  if (text.length <= LIMIT) { try { await host.writeClipboard(text); method = 'host'; } catch { /* try the next */ } }
  if (!method) { try { await navigator.clipboard.writeText(text); method = 'navigator'; } catch { /* next */ } }
  if (!method) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    try { if (document.execCommand('copy')) method = 'execCommand'; } catch { /* next */ }
    ta.remove();
  }
  if (!method && text.length > LIMIT) { // last resort: the host accepts only a part
    body = text.slice(-LIMIT);
    try { await host.writeClipboard(body); method = 'host (truncated)'; } catch { /* give up */ }
  }
  clipMethod = method || 'FAILED';
  toast(!method ? 'Could not copy — see diagnostics (i)' : body.length < text.length ? `Copied the last ${LIMIT.toLocaleString()} characters of ${what} (clipboard limit)` : `Copied ${what}`);
  renderDiag();
  return !!method;
};

// ---- send to the chat ---------------------------------------------------------

// Fills OpenChamber's chat field (host.compose, mode 'append': it adds to what the owner already typed). It NEVER sends:
// no `send`, no host.prompt, no startSession; the owner reads it and presses send themselves. The text is made from the
// stored output of the block (not the page), so it works for a folded block and past the lines shown on screen.
const sendToChat = async (vb: VB, explain: boolean, btn: HTMLButtonElement) => {
  const m = vb.meta;
  const msg = buildChatMessage({ cmd: m.cmd, output: vb.view.text(), exit: m.exit, cwd: short(m.cwd), explain });
  const cut = msg.omittedLines > 0 || msg.cutLine ? ` (output cut: ${msg.omittedLines > 0 ? `${msg.omittedLines.toLocaleString('en-US')} lines omitted` : 'last line cut'})` : '';
  try {
    // Hosts older than compose (or a frame without it) do not have the method at all.
    if (typeof (host as { compose?: unknown }).compose !== 'function') throw Object.assign(new Error('compose is not available'), { code: 'UNSUPPORTED' });
    await host.compose({ text: msg.text, mode: 'append' });
    toast(`Put in the chat field${cut}`, 2800);
    if (btn.classList.contains('tbtn')) flash(btn, 'chat');
  } catch (e) {
    const code = String((e as { code?: unknown })?.code ?? (e instanceof Error ? e.message : e));
    const copied = await copyText(msg.text, 'o texto'); // fallback: the owner can paste it into the chat
    toast(copied ? `Could not fill the chat field (${code}). The text was copied: paste it into the chat.${cut}` : `Could not fill the chat field (${code}) or copy the text.`, 6000);
  }
};

// ---- pinned blocks ----------------------------------------------------------------------------------------------------------
// A pinned block lives in a section at the top of its tab's list, in the order the blocks were run; unpinning puts it back where it belongs. What is
// saved is only the set of ids (host.storage 'pins1', keyed by the service's store id + session, see core/pins.ts): nothing in the service's own
// saved state is touched. A block that is pinned keeps working like any other (fold, filter, copy, links).
const refreshPinned = (tab: Tab) => {
  const n = tab.pinEl.querySelectorAll(':scope > .block').length;
  const sec = pinSection(n);
  tab.pinEl.style.display = sec.visible ? '' : 'none';
  (tab.pinEl.querySelector('.pinhead span') as HTMLElement).textContent = sec.label;
};
const setPinned = (vb: VB, value: boolean, remember = true) => {
  const tab = vb.tab;
  if (remember) { if (value) tab.pins.add(vb.meta.id); else tab.pins.delete(vb.meta.id); savePins(); }
  const inPinned = vb.el.parentElement === tab.pinEl;
  if (value !== inPinned) {
    const siblings = (box: HTMLElement) => [...box.children].filter((c): c is HTMLElement => c.classList.contains('block'));
    const target = value ? tab.pinEl : tab.list;
    const beforeId = insertBefore(siblings(target).map((c) => Number(c.dataset.id)), vb.meta.id);
    const ref = beforeId === null ? null : siblings(target).find((c) => Number(c.dataset.id) === beforeId) ?? null;
    target.insertBefore(vb.el, ref);
  }
  vb.el.classList.toggle('pinned', value);
  vb.star.style.display = value ? '' : 'none';
  vb.pinBtn.classList.toggle('on', value);
  vb.pinBtn.title = value ? 'Unpin this block' : 'Pin this block to the top';
  vb.pinBtn.setAttribute('aria-label', vb.pinBtn.title);
  vb.pinBtn.setAttribute('aria-pressed', String(value));
  refreshPinned(tab);
};

// ---- find in blocks (one bar per pane) ---------------------------------------------------------------------------------------------------
const markHits = (pane: Pane, r: SearchResult | null) => {
  for (const vb of pane.marked) { vb.el.classList.remove('hit'); vb.hits.style.display = 'none'; }
  pane.marked.clear();
  if (!r) return;
  const tab = tabOf(pane);
  if (!tab) return;
  for (const [id, n] of r.perBlock) {
    const vb = tab.blocks.get(id);
    if (!vb) continue;
    vb.el.classList.add('hit');
    vb.hits.textContent = `${n}${r.truncated.has(id) ? '+' : ''} ${n === 1 || (n === 0) ? 'match' : 'matches'}`;
    vb.hits.style.display = '';
    pane.marked.add(vb);
  }
};
/** Takes the search to one match: unfolds its block (the saved fold state is left alone), shows the lines outside the window if it is there, scrolls, highlights. */
const gotoHit = (pane: Pane, hit: Hit | null) => {
  pane.curHit?.classList.remove('curhit');
  pane.curHit = null;
  const tab = tabOf(pane);
  if (!hit || !tab) return;
  const vb = tab.blocks.get(hit.id);
  if (!vb) return;
  if (vb.flt.isOpen()) vb.flt.close(); // its own filter would hide the line
  if (vb.collapsed) setCollapsed(vb, false, false);
  flushLines(vb);
  if (hit.row < vb.base) { // outside the 2000-line window: show everything
    vb.expanded = true;
    vb.base = 0;
    vb.lines.replaceChildren();
    for (let i = 0; i < vb.view.lineCount(); i++) vb.view.dirty.add(i);
    flushLines(vb);
  }
  const row = vb.lines.children[hit.row - vb.base] as HTMLElement | undefined;
  if (!row) return;
  row.classList.add('curhit');
  pane.curHit = row;
  select(tab, vb.meta.id, false);
  row.scrollIntoView({ block: 'center' });
};
/** Blocks of this tab went away (the service's limit of 200, "Clear", a restart): the "Pinned" header, the saved pins and an open search follow at once. */
const blocksGone = (tab: Tab) => {
  prunePins(tab.pins, tab.blocks);
  savePins();
  refreshPinned(tab);
  for (const pane of paneEls) if (tabOf(pane) === tab && pane.sui.isOpen()) pane.sui.refreshNow();
};
const touchSearch = (tab: Tab) => { for (const pane of paneEls) if (pane.sui?.isOpen() && tabOf(pane) === tab) pane.sui.refreshSoon(); };

// ---- compact mode ---------------------------------------------------------------------------------------------------------------------------
/** Compact: the actions live in the header, in the flow just before the status (they replace the folder row, which is hidden), so on hover they push the command's end
 *  instead of covering the status, the duration or "Explain error". Otherwise they are in the second row, as always. */
const placeActions = (vb: VB) => {
  const meta = vb.head.querySelector('.meta') as HTMLElement;
  if (compact) { if (vb.actions.parentElement !== meta) meta.prepend(vb.actions); } else if (vb.actions.parentElement !== vb.subrow) vb.subrow.append(vb.actions);
};
const applyCompact = () => {
  document.documentElement.classList.toggle('compact', compact);
  for (const t of tabs.values()) for (const vb of t.blocks.values()) { placeActions(vb); paintMeta(vb); } // (the header's tooltip carries what the layout hides)
};

// ---- links in the output ------------------------------------------------------------------------------------------------------------
// core/links.ts finds them in each line's text and core/ansi.ts draws them as `<span class="lk u|p" data-s data-e>` (offsets only). There is no
// href and nothing here navigates: a click on a URL asks the host to open it (host.openUrl, http(s) only, checked again here); a ⌘/Ctrl+click
// on a `file:line[:col]` path copies it. (The SDK has no simple way to open a file in an editor, so that is not attempted.)
const openLink = async (url: string) => {
  const safe = safeHttpUrl(url); // the same gate the detector used: never anything but a plain http(s) URL
  if (!safe) return;
  try {
    if (typeof (host as { openUrl?: unknown }).openUrl !== 'function') throw new Error('openUrl is not available');
    await host.openUrl(safe);
  } catch {
    await copyText(safe, 'the link');
    toast('Could not open the link here — it was copied instead', 3500);
  }
};
/** The link under an event inside a block's output: its line number and the link looked up again in that line's text. */
const linkAt = (vb: VB, e: Event) => {
  const span = (e.target as HTMLElement | null)?.closest?.('.lk') as HTMLElement | null;
  if (!span || !(vb.lines.contains(span) || vb.flt.flines.contains(span))) return null;
  let row: Element | null = span;
  const box = vb.flt.flines.contains(span) ? vb.flt.flines.querySelector('.frows') : vb.lines; // the filtered list, or the normal one
  while (row && row.parentElement !== box) row = row.parentElement;
  if (!row || !box) return null;
  const s = Number(span.dataset.s);
  const en = Number(span.dataset.e);
  if (!Number.isInteger(s) || !Number.isInteger(en)) return null;
  const line = box === vb.lines ? Array.prototype.indexOf.call(vb.lines.children, row) + vb.base : Number((row as HTMLElement).dataset.r);
  if (!Number.isInteger(line) || line < 0) return null;
  const link = findLinks(vb.view.lineText(line)).find((l) => l.start === s && l.end === en);
  return link ? { span, link } : null;
};
const onOutputClick = (vb: VB, e: MouseEvent) => {
  if (e.button !== 0) return;
  const hit = linkAt(vb, e);
  if (!hit) return;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.containsNode(hit.span, true)) return; // the owner is selecting text: not a click on the link
  if (hit.link.kind === 'url') { e.preventDefault(); void openLink(hit.link.url); return; }
  if (e.metaKey || e.ctrlKey) { e.preventDefault(); void copyText(pathText(hit.link), 'path'); }
};
const hintLink = (vb: VB, e: MouseEvent) => {
  const hit = linkAt(vb, e);
  if (!hit || hit.span.title) return;
  hit.span.title = hit.link.kind === 'url' ? `Open ${hit.link.url}` : `${pathText(hit.link)} — ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'}+click copies it`; // (a DOM property: never parsed as HTML)
};

const copyMarkdown = (vb: VB, b: HTMLButtonElement) => {
  // From the text the panel keeps for the block, not from the page: the same for a folded block and for 50 000 lines. If it cannot fit the clipboard
  // the oldest lines are left out and the block says so, so the fence is always whole.
  const r = buildMarkdown({ cmd: vb.meta.cmd, output: vb.view.text(), maxChars: LIMIT });
  const what = r.omittedLines > 0 ? `as Markdown (${r.omittedLines.toLocaleString('en-US')} earlier lines left out: clipboard limit)` : 'as Markdown';
  void copyText(r.text, what).then((ok) => ok && flash(b, 'markdown'));
};

// ---- blocks -----------------------------------------------------------------

const outputText = (vb: VB) => vb.view.text();
const bothText = (vb: VB) => `$ ${vb.meta.cmd}\n${outputText(vb)}`.trimEnd();

const makeBlock = (tab: Tab, m: Meta): VB => {
  const root = el('div', 'block');
  root.dataset.id = String(m.id);
  const head = el('div', 'bhead');
  const cmdrow = el('div', 'cmdrow');
  const headCmd = el('span', 'cmd');
  const foldBtn = el('button', 'fold', icon('chevron'));
  foldBtn.type = 'button';
  foldBtn.title = 'Collapse';
  foldBtn.setAttribute('aria-label', 'Collapse or expand this block');
  foldBtn.setAttribute('aria-expanded', 'true');
  foldBtn.addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor focused
  cmdrow.append(foldBtn, el('span', 'chev', '❯'), headCmd);
  const metaBox = el('div', 'meta');
  const hits = el('span', 'hits'); // "N matches" of the pane's search
  hits.style.display = 'none';
  const star = el('button', 'pinmark', icon('star')); // shown while the block is pinned
  star.type = 'button';
  star.title = 'Pinned — click to unpin';
  star.setAttribute('aria-label', 'Unpin this block');
  star.style.display = 'none';
  star.addEventListener('mousedown', (e) => e.preventDefault());
  const dur = el('span');
  const pill = el('span', 'pill');
  const cnt = el('span', 'cnt'); // folded: "N lines", at the right of the header
  const explain = el('button', 'explain', `${icon('chat')}<span>Explain error</span>`);
  explain.type = 'button';
  explain.setAttribute('aria-label', 'Explain error');
  explain.title = 'Fills the chat field with the command, its output and a request to explain it (does not send)';
  explain.style.display = 'none';
  explain.addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor focused
  metaBox.append(explain, hits, star, cnt, dur, pill);
  head.append(cmdrow, metaBox);
  const subrow = el('div', 'bsub');
  const sub = el('span', 'cwd');
  const prev = el('span', 'prev'); // folded: first line of the output
  const view = new AnsiView();
  const out = el('div', 'out');
  const more = el('div', 'more');
  const lines = el('div', 'lines');
  const note = el('div', 'note');
  const flt = attachBlockFilter({ view, out, isCollapsed: () => vb.collapsed, expand: () => setCollapsed(vb, false, false) });
  out.append(flt.bar, more, lines, flt.flines, note);
  const actions = el('div', 'actions');
  subrow.append(sub, prev, actions);
  const altBox = el('div', 'altbox');
  root.append(head, subrow, altBox, out);

  const vb: VB = {
    tab, altBox, alt: null, meta: m, view, have: 0, pulling: false, again: false, el: root, headCmd, dur, pill, sub, out, more, lines, note, actions,
    base: 0, expanded: false, collapsed: false, fresh: tab.initialDone,
    pending: createPendingToggle((fn, ms) => setTimeout(fn, ms), (h) => clearTimeout(h as ReturnType<typeof setTimeout>)),
    foldBtn, prev, cnt, subrow, head, explain, flt, hits, star, pinBtn: null as unknown as HTMLButtonElement,
  };
  explain.addEventListener('click', () => { void sendToChat(vb, true, explain); });
  lines.addEventListener('click', (e) => onOutputClick(vb, e));
  flt.flines.addEventListener('click', (e) => onOutputClick(vb, e));
  flt.flines.addEventListener('mouseover', (e) => hintLink(vb, e));
  star.addEventListener('click', (e) => { e.stopPropagation(); setPinned(vb, false); });
  lines.addEventListener('mouseover', (e) => hintLink(vb, e));

  const pinBtn = tbtn('star', 'Pin this block to the top', () => setPinned(vb, !vb.tab.pins.has(vb.meta.id)));
  vb.pinBtn = pinBtn;
  actions.append(
    tbtn('copy', 'Copy command', (b) => { void copyText(vb.meta.cmd, 'command').then((ok) => ok && flash(b, 'copy')); }),
    tbtn('output', 'Copy output  (⌘⇧C)', (b) => { void copyText(outputText(vb), 'output').then((ok) => ok && flash(b, 'output')); }),
    tbtn('both', 'Copy command + output', (b) => { void copyText(bothText(vb), 'command + output').then((ok) => ok && flash(b, 'both')); }),
    tbtn('markdown', 'Copy as Markdown (a ```sh block with the command and the output)', (b) => copyMarkdown(vb, b)),
    tbtn('chat', 'Send to chat (fills the chat field, does not send)', (b) => { void sendToChat(vb, false, b); }),
    tbtn('filter', 'Filter the lines of this block', () => vb.flt.open()),
    pinBtn,
    tbtn('bookmark', 'Save this command… (name it; turn parts into {{parameters}})', () => { const p = paneFor(vb.tab.id) ?? focusedPane(); p.sp.openForm({ name: suggestName(vb.meta.cmd), command: vb.meta.cmd }); }),
    tbtn('edit', 'Put the command in the editor', () => { setInput(paneFor(vb.tab.id) ?? focusedPane(), vb.meta.cmd); }),
    tbtn('replay', 'Run again', () => { void submit(vb.tab, vb.meta.cmd); }),
  );
  const stopBtn = tbtn('stop', 'Interrupt (Ctrl-C)', () => { void interrupt(vb.tab); });
  stopBtn.classList.add('stopbtn');
  actions.append(stopBtn);

  placeActions(vb); // (compact mode keeps them in the header)
  root.addEventListener('mousedown', () => select(tab, m.id, false));
  // The header (and the folded summary row) toggles. Rules live in toggleDecision(): the arrow always works, a selection
  // elsewhere (⌘A, output text) never blocks, and a click on the command text waits a moment so that a double-click
  // (select a word) does not fold the block.
  const selectionInCmd = () => {
    const sel = window.getSelection();
    return !!sel && !sel.isCollapsed && !!sel.anchorNode && !!sel.focusNode && headCmd.contains(sel.anchorNode) && headCmd.contains(sel.focusNode);
  };
  const onToggle = (e: MouseEvent) => {
    if (e.detail > 1) vb.pending.cancel(); // second click of a double-click: no toggle
    const t = e.target as HTMLElement;
    const onFold = !!t.closest('.fold');
    const d = toggleDecision({
      onFold, onControl: !onFold && (!!t.closest('.actions') || !!t.closest('button')), onCmdText: !!t.closest('.cmd'),
      detail: e.detail, selectionInCmd: selectionInCmd(),
    });
    if (d === 'no') return;
    if (onFold) window.getSelection()?.removeAllRanges(); // a click on the arrow clears an old selection, like any click
    if (d === 'now') { setCollapsed(vb, !vb.collapsed, true, true); return; }
    vb.pending.schedule(() => setCollapsed(vb, !vb.collapsed, true, true), () => vb.el.isConnected && tab.blocks.get(vb.meta.id) === vb);
  };
  head.addEventListener('click', onToggle);
  subrow.addEventListener('click', (e) => { if (vb.collapsed) onToggle(e); });
  more.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('button')) return;
    vb.expanded = true;
    vb.base = 0;
    vb.lines.replaceChildren();
    for (let i = 0; i < vb.view.lineCount(); i++) vb.view.dirty.add(i);
    flushLines(vb);
  });
  return vb;
};

// ---- full-screen programs -------------------------------------------------------------------------------------
// While the service says a block is in the alternate screen, its card shows an xterm.js terminal (src/panel/altterm.ts) instead of the output lines; when the program
// leaves (or the command ends, even if it died without leaving) the terminal is dropped and the block is a normal one again, with the output it had before and after.

const rawAnswer = (j: any): RawAnswer | null =>
  j && typeof j === 'object' && typeof j.active === 'boolean' && typeof j.data === 'string' && Number.isSafeInteger(j.next) && Number.isSafeInteger(j.from) && typeof j.reset === 'boolean' && typeof j.more === 'boolean' && Number.isSafeInteger(j.gen) && Number.isSafeInteger(j.seen) && Number.isSafeInteger(j.total) ? (j as RawAnswer) : null;

/** The terminal takes the visible height of the list (minus the card's header), so a full-screen program has a real screen to draw on. */
const sizeAltBox = (vb: VB) => {
  const h = vb.tab.list.clientHeight;
  const room = h > 0 ? h - vb.head.offsetHeight - vb.subrow.offsetHeight - 40 : 440;
  vb.altBox.style.height = `${Math.max(200, Math.min(1400, Math.floor(room)))}px`;
};
const syncAlt = (vb: VB) => {
  const on = vb.meta.alt === true && vb.meta.state !== 'done';
  vb.el.classList.toggle('alt', on);
  if (on && !vb.alt) {
    if (vb.collapsed) setCollapsed(vb, false, false); // a screen to look at: unfold it (the saved fold state is not touched)
    sizeAltBox(vb);
    const sid = vb.tab.id;
    const id = vb.meta.id;
    vb.alt = createAltTerm({
      box: vb.altBox,
      pull: async (from, gen) => {
        const r = await call('GET', `/raw?sessionId=${encodeURIComponent(sid)}&id=${id}&from=${from}${gen === null ? '' : `&gen=${gen}`}`);
        return r.status === 200 ? rawAnswer(r.json) : null;
      },
      send: async (data) => (await call('POST', '/input', { sessionId: sid, data })).status === 200,
      resize: (c, r) => { void call('POST', '/resize', { sessionId: sid, cols: c, rows: r, alt: true }); },
    });
    const pane = paneFor(sid);
    if (pane && pane === focusedPane()) vb.alt.focus(); // (the pane the user is working in; the other pane's terminal is focused by clicking it)
    vb.el.scrollIntoView({ block: 'start' });
  } else if (!on && vb.alt) {
    const had = vb.alt.hasFocus();
    vb.alt.dispose();
    vb.alt = null;
    if (had) paneFor(vb.tab.id)?.ta.focus(); // the keys go back to the editor
  }
};
const refitAlts = () => { for (const t of tabs.values()) for (const vb of t.blocks.values()) if (vb.alt) { sizeAltBox(vb); vb.alt.refit(); } };
const pokeAlts = () => { for (const t of tabs.values()) for (const vb of t.blocks.values()) vb.alt?.poke(); };

const paintMeta = (vb: VB) => {
  const m = vb.meta;
  vb.headCmd.textContent = m.cmd;
  vb.headCmd.title = compact ? `${m.cmd}\n${m.cwd}` : ''; // compact mode hides the folder and cuts a long command: the tooltip has both
  vb.sub.textContent = short(m.cwd);
  vb.subrow.title = vb.collapsed ? short(m.cwd) : '';
  vb.el.classList.remove('ok', 'fail', 'running', 'pending', 'interrupted');
  const kind = m.state === 'done' ? (m.interrupted ? 'interrupted' : m.exit === 0 ? 'ok' : 'fail') : m.state;
  vb.el.classList.add(kind);
  vb.explain.style.display = canExplain(m) ? '' : 'none';
  vb.pill.innerHTML = m.state === 'done' ? (m.interrupted ? '⏹ interrupted' : m.exit === 0 ? '✓' : `✕ ${m.exit}`) : '<span class="spin"></span> running';
  vb.pill.title = m.interrupted ? 'Was running when the service stopped; the real result is not known' : '';
  vb.dur.textContent = m.state === 'done' && m.endedAt ? fmt(m.endedAt - m.startedAt) : '';
  (vb.actions.querySelector('.stopbtn') as HTMLElement).style.display = m.state === 'done' ? 'none' : '';
  const notes: string[] = [];
  if (m.fullscreen && !m.alt) notes.push('This program used the full screen (vim, less, htop…). Its screen is not kept: only what it printed before and after is shown here.');
  if (m.truncated) notes.push('Output was capped; the rest was dropped (the cap shrinks as more tabs are open).');
  vb.note.textContent = notes.join(' ');
  vb.note.classList.toggle('warn', notes.length > 0);
  vb.note.style.display = notes.length ? '' : 'none';
  maybeAutoCollapse(vb);
  syncAlt(vb);
};

// Folded: the output DOM is not mounted (only the AnsiView keeps the text), so a running block costs nothing to draw.
const paintPreview = (vb: VB) => {
  const p = previewFromLines(vb.view.lineCount(), (i) => vb.view.lineText(i));
  vb.prev.textContent = p.first;
  vb.cnt.textContent = linesLabel(p.lines);
};

const flushLines = (vb: VB) => {
  touchSearch(vb.tab); // the pane's search (if open) follows the new output
  if (vb.collapsed) { vb.view.dirty.clear(); paintPreview(vb); return; }
  const count = vb.view.lineCount();
  // Keep the DOM small: only the last WINDOW lines are mounted unless the user expanded.
  if (!vb.expanded && count - vb.base > WINDOW + 500) {
    const drop = count - vb.base - WINDOW;
    for (let i = 0; i < drop; i++) vb.lines.firstElementChild?.remove();
    vb.base += drop;
  }
  while (vb.lines.childElementCount < count - vb.base) vb.lines.append(el('div'));
  const kids = vb.lines.children;
  for (const i of vb.view.dirty) {
    const k = kids[i - vb.base];
    if (k && i < count) k.innerHTML = vb.view.lineHtml(i);
  }
  vb.view.dirty.clear();
  vb.more.innerHTML = vb.base > 0 ? `… ${vb.base.toLocaleString()} earlier lines hidden · <button type="button">show all</button>` : '';
  vb.more.style.display = vb.base > 0 ? '' : 'none';
  vb.out.classList.toggle('none', count === 0);
  vb.flt.onOutput(); // the filter (if one is set) follows the new lines
};

const pendingFlush = new Set<VB>();
let flushQueued = false;
const queueFlush = (vb: VB) => {
  pendingFlush.add(vb);
  if (flushQueued) return;
  flushQueued = true;
  // rAF keeps it smooth; the timer covers a hidden tab, where rAF is paused.
  const run = () => {
    if (!flushQueued) return;
    flushQueued = false;
    const touched = new Set<Tab>();
    for (const b of pendingFlush) { flushLines(b); touched.add(b.tab); }
    pendingFlush.clear();
    for (const t of touched) if (t.stick) scrollEnd(t);
  };
  requestAnimationFrame(run);
  setTimeout(run, 120);
};

// ---- fold (collapse / expand) -------------------------------------------------

// Writes are debounced (a "collapse all" is one write), and flushed when the page is hidden or closed so a reload right
// after a click does not lose the toggle. Fold state and tab names/active tab each have their own key and flag.
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let foldDirty = false;
let pinsDirty = false;
let tabsDirty = false;
let layoutDirty = false;
const flushSaves = () => {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (foldDirty) {
    foldDirty = false;
    const folds = new Map<string, Map<number, boolean>>();
    const live = new Map<string, number[]>();
    for (const t of tabs.values()) {
      for (const id of [...t.fold.keys()]) if (!t.blocks.has(id)) t.fold.delete(id); // blocks that are gone leave no state behind
      folds.set(t.id, t.fold);
      live.set(t.id, [...t.blocks.keys()]);
    }
    void host.storage.set(FOLD_KEY, serializeFoldAll(folds, live, boot) as never).catch(() => undefined);
  }
  if (pinsDirty) {
    pinsDirty = false;
    const pins = new Map<string, Set<number>>();
    const live = new Map<string, number[]>();
    for (const t of tabs.values()) { pins.set(t.id, t.pins); live.set(t.id, [...t.blocks.keys()]); }
    void host.storage.set(PINS_KEY, serializePins(pins, live, boot) as never).catch(() => undefined);
  }
  if (tabsDirty) {
    tabsDirty = false;
    void host.storage.set('tabs', serializeTabs(names, tabs.keys(), focusedSession(layout), boot) as never).catch(() => undefined);
  }
  if (layoutDirty) {
    layoutDirty = false;
    void host.storage.set('layout1', serializeLayout(layout, boot) as never).catch(() => undefined);
  }
};
const scheduleSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flushSaves, 120); };
const saveFold = () => { foldDirty = true; scheduleSave(); };
const savePins = () => { if (!bootKnown) return; pinsDirty = true; scheduleSave(); };
const saveTabs = () => { if (!bootKnown) return; tabsDirty = true; scheduleSave(); };
const saveLayout = () => { if (!bootKnown || !layout.panes.length) return; layoutDirty = true; scheduleSave(); };
window.addEventListener('pagehide', flushSaves);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSaves(); });

let foldAllBtn: HTMLButtonElement | null = null;
const renderFoldAll = () => {
  if (!foldAllBtn) return;
  const tab = focusedTab();
  const blocks = tab ? [...tab.blocks.values()] : [];
  const anyOpen = blocks.some((b) => !b.collapsed);
  foldAllBtn.innerHTML = icon(anyOpen ? 'foldall' : 'unfoldall');
  foldAllBtn.title = anyOpen ? 'Collapse all blocks' : 'Expand all blocks';
  foldAllBtn.disabled = blocks.length === 0;
};

const mountOutput = (vb: VB) => {
  vb.el.append(vb.out);
  vb.lines.replaceChildren();
  const count = vb.view.lineCount();
  // Rebuild only what is shown: a 50k-line output comes back as its last WINDOW lines (+ "show all").
  vb.base = !vb.expanded && count > WINDOW + 500 ? count - WINDOW : 0;
  vb.view.dirty.clear();
  for (let i = vb.base; i < count; i++) vb.view.dirty.add(i);
  flushLines(vb);
};

const setCollapsed = (vb: VB, value: boolean, remember = true, fromUser = false) => {
  vb.pending.cancel(); // whoever changes the fold state wins over a click that was still waiting for a double-click
  if (remember) { vb.tab.fold.set(vb.meta.id, value); saveFold(); }
  if (vb.collapsed !== value) {
    vb.collapsed = value;
    if (value) {
      vb.out.remove();
      vb.lines.replaceChildren();
      vb.base = 0;
      vb.view.dirty.clear();
      paintPreview(vb);
    } else { mountOutput(vb); vb.flt.onShown(); }
    vb.el.classList.toggle('collapsed', value);
    vb.foldBtn.setAttribute('aria-expanded', String(!value));
    vb.foldBtn.title = value ? 'Expand' : 'Collapse';
    vb.subrow.title = value ? short(vb.meta.cwd) : '';
    if (fromUser && value && !vb.tab.stick) { // a folded block must not jump out of view
      const l = vb.tab.list.getBoundingClientRect();
      const r = vb.el.getBoundingClientRect();
      if (r.top < l.top || r.bottom > l.bottom) vb.el.scrollIntoView({ block: 'nearest' });
    }
  }
  renderFoldAll();
};
const setAll = (tab: Tab, value: boolean) => { for (const vb of tab.blocks.values()) setCollapsed(vb, value); };

// Opt-in: a block that ends with success and is long folds once, when it finishes. A choice made by hand wins.
const maybeAutoCollapse = (vb: VB) => {
  if (!vb.fresh || vb.meta.state !== 'done' || vb.have < vb.meta.len) return;
  vb.fresh = false; // decided once; changing the setting later does not touch old blocks
  if (!vb.tab.fold.has(vb.meta.id) && shouldAutoCollapse(vb.meta, vb.view.lineCount(), auto)) setCollapsed(vb, true);
};

const isBusy = (tab: Tab) => [...tab.blocks.values()].some((b) => b.meta.state !== 'done'); // derived from the blocks, never stored
const anyBusy = () => [...tabs.values()].some(isBusy);
const scrollEnd = (tab: Tab) => { tab.list.scrollTop = tab.list.scrollHeight; };

const stripOut = (m: any): Meta => { const { data: _d, from: _f, out: _o, sessionId: _s, ...rest } = m; return rest as Meta; };

const pull = async (vb: VB): Promise<void> => {
  if (vb.pulling) { vb.again = true; return; }
  vb.pulling = true;
  try {
    do {
      vb.again = false;
      while (true) {
        const r = await call<Meta & { data: string; from: number }>('GET', `/out?id=${vb.meta.id}&from=${vb.have}&sessionId=${encodeURIComponent(vb.tab.id)}`);
        if (r.status !== 200 || !r.json) break;
        const data = r.json.data ?? '';
        if (data) { vb.view.feed(data); vb.have += data.length; queueFlush(vb); }
        vb.meta = { ...vb.meta, ...stripOut(r.json) };
        if (!data || vb.have >= r.json.len) break;
      }
      paintMeta(vb);
      renderChrome();
    } while (vb.again);
  } catch { /* the next poll retries */ } finally { vb.pulling = false; }
};

const upsert = (tab: Tab, m: Meta & { out?: string }, fromState = false) => {
  let vb = tab.blocks.get(m.id);
  const wasDone = vb ? vb.meta.state === 'done' : false;
  // A block that finishes while the panel is open is "a command ended" (a block that arrives already finished with the first
  // snapshot, or restored from disk, is not).
  const ended = m.state === 'done' && tab.initialDone && !wasDone;
  if (!vb) {
    vb = makeBlock(tab, stripOut(m));
    tab.blocks.set(m.id, vb);
    touchHistory();
    if (tab.fold.get(m.id)) setCollapsed(vb, true, false);
    tab.list.querySelector('.empty')?.remove();
    tab.list.append(vb.el);
    if (tab.pins.has(m.id)) setPinned(vb, true, false); // (after it is in the list: pinning moves it to the section at the top)
    tab.order = [...tab.blocks.keys()].sort((a, b) => a - b);
  }
  vb.meta = stripOut(m);
  if (fromState && typeof m.out === 'string' && vb.have === 0 && m.out) { vb.view.feed(m.out); vb.have = m.out.length; queueFlush(vb); }
  paintMeta(vb);
  if (m.len > vb.have) void pull(vb);
  if (ended) { announce(tab, m); gitRefreshTab(tab.id); }
  return vb;
};

const emptyState = (tab: Tab) => {
  if (tab.blocks.size || tab.list.querySelector('.empty')) return;
  tab.list.append(el('div', 'empty', '<p><b>Termblocks</b> — one card per command.</p><p>Type below and press <kbd>⏎</kbd>. Click a card’s header to fold it. Hover a card to copy its command or output; <kbd>⌘</kbd><kbd>↑</kbd>/<kbd>↓</kbd> moves between cards, <kbd>⌘</kbd><kbd>⇧</kbd><kbd>C</kbd> copies the selected output. Paste several lines and they run as one block. <b>+</b> opens another shell in a new tab.</p>'));
};

const select = (tab: Tab, id: number | null, scroll = true) => {
  if (tab.selected !== null) tab.blocks.get(tab.selected)?.el.classList.remove('selected');
  tab.selected = id;
  if (id !== null) {
    const vb = tab.blocks.get(id);
    vb?.el.classList.add('selected');
    if (scroll) vb?.el.scrollIntoView({ block: 'nearest' });
  }
};
const moveSelection = (tab: Tab, dir: -1 | 1) => {
  const order = tab.order;
  if (!order.length) return;
  const i = tab.selected === null ? (dir < 0 ? order.length : -1) : order.indexOf(tab.selected);
  const next = order[Math.max(0, Math.min(order.length - 1, i + dir))]!;
  tab.stick = next === order[order.length - 1];
  select(tab, next);
};

// ---- tabs ---------------------------------------------------------------------

let tabsBar: HTMLElement;
let plusGroup: HTMLElement;
let splitRightBtn: HTMLButtonElement;
let splitBelowBtn: HTMLButtonElement;
let unsplitBtn: HTMLButtonElement;
let confirmBar: HTMLElement;
let confirmFor: string | null = null;

const tabName = (tab: Tab) => names.get(tab.id) ?? autoName(short(tab.snap?.cwd ?? ''));

const createTab = (id: string): Tab => {
  const list = el('div', 'list');
  const pinEl = el('div', 'pinned'); // "Pinned": the pinned blocks, above everything else
  pinEl.append(el('div', 'pinhead', `${icon('star')}<span>Pinned</span>`));
  pinEl.style.display = 'none';
  list.append(pinEl);
  const btn = el('div', 'tab');
  btn.setAttribute('role', 'tab');
  const stat = el('span', 'tstat');
  const label = el('span', 'tname');
  const x = el('button', 'tx', icon('x'));
  x.type = 'button';
  x.title = 'Close this tab';
  x.setAttribute('aria-label', 'Close this tab');
  x.addEventListener('mousedown', (e) => e.preventDefault());
  btn.append(stat, label, x);
  const tab: Tab = {
    id, blocks: new Map(), order: [], snap: null, selected: null, stick: true, initialDone: false,
    pins: savedPins.get(id) ?? new Set(), pinEl, fold: savedFolds.get(id) ?? new Map(), list, btn, label, stat, draft: '', scrollTop: 0,
  };
  list.addEventListener('scroll', () => { tab.stick = list.scrollHeight - list.scrollTop - list.clientHeight < 60; });
  btn.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('.tx, input')) showInFocusedPane(tab.id); });
  label.addEventListener('dblclick', () => startRename(tab));
  x.addEventListener('click', (e) => { e.stopPropagation(); askClose(tab); });
  tabs.set(id, tab);
  stash.append(list);
  return tab;
};

const removeTab = (id: string) => {
  const tab = tabs.get(id);
  if (!tab) return;
  for (const vb of tab.blocks.values()) { vb.pending.cancel(); vb.flt.dispose(); vb.alt?.dispose(); vb.alt = null; pendingFlush.delete(vb); }
  tabs.delete(id);
  touchHistory();
  names.delete(id);
  notifier.forget(id);
  tab.list.remove();
  tab.btn.remove();
  if (confirmFor === id) hideConfirm();
};

// ---- panes and the divider ------------------------------------------------------------------------------------------

const totalPx = () => (effectiveOrientation(layout.orientation, panesEl.clientWidth) === 'row' ? panesEl.clientWidth : panesEl.clientHeight);

/** Puts the layout on screen: which pane is visible, which list is in which pane, the sizes, the focus ring. */
const applyLayout = () => {
  const split = isSplit(layout);
  const eff = effectiveOrientation(layout.orientation, panesEl.clientWidth);
  panesEl.dataset.orient = eff;
  panesEl.classList.toggle('split', split);
  paneEls[1]!.el.style.display = split ? '' : 'none';
  divider.style.display = split ? '' : 'none';
  const r = clampRatio(layout.ratio, totalPx());
  paneEls[0]!.el.style.flex = split ? `${r} 1 0px` : '1 1 0px';
  paneEls[1]!.el.style.flex = `${1 - r} 1 0px`;
  divider.setAttribute('aria-orientation', eff === 'row' ? 'vertical' : 'horizontal');
  divider.setAttribute('aria-valuenow', String(Math.round(r * 100)));
  // Lists: each shown session's list goes into its pane; the others wait in the stash. A moved list loses its scroll position.
  const shown = new Set(layout.panes);
  for (const tab of tabs.values()) {
    if (shown.has(tab.id)) continue;
    if (tab.list.parentElement !== stash) { tab.scrollTop = tab.list.scrollTop; stash.append(tab.list); }
  }
  layout.panes.forEach((sid, i) => {
    const tab = tabs.get(sid);
    const host = paneEls[i]!.host;
    if (!tab || tab.list.parentElement === host) return;
    host.replaceChildren(tab.list);
    tab.list.scrollTop = tab.stick ? tab.list.scrollHeight : tab.scrollTop;
  });
  for (const pane of paneEls) pane.el.classList.toggle('focused', split && pane.idx === layout.focused);
};

/** Every change of layout goes through here: drafts follow their session, DOM and storage are updated. */
const setLayout = (next: Layout, focusEditor = false) => {
  for (const pane of paneEls) { // what was typed stays with the session it was typed for
    const oldSid = layout.panes[pane.idx];
    if (oldSid !== undefined && oldSid !== next.panes[pane.idx]) { const t = tabs.get(oldSid); if (t) t.draft = pane.ta.value; }
  }
  const prev = layout;
  layout = next;
  for (const pane of paneEls) {
    const sid = next.panes[pane.idx];
    if (sid !== undefined && prev.panes[pane.idx] !== sid) { pane.ta.value = tabs.get(sid)?.draft ?? ''; autosize(pane.ta); pane.hIdx = -1; endSlots(pane); pane.sp.close(); }
    if (sid === undefined && pane.ta.value) { pane.ta.value = ''; endSlots(pane); }
  }
  for (const tab of tabs.values()) if (next.panes.includes(tab.id) && tab.stick) queueMicrotask(() => scrollEnd(tab));
  applyLayout();
  saveLayout();
  saveTabs();
  renderChrome();
  sendResize(); // the panes changed size
  if (focusEditor) focusedPane().ta.focus();
};
let layoutNeedsDom = false; // a layout read from storage has not been put on screen yet
const reconcileLayout = (fallback: string | null) => {
  const next = reconcile(layout, [...tabs.keys()], fallback);
  if (layoutNeedsDom || !sameLayout(layout, next)) { layoutNeedsDom = false; setLayout(next); }
};

const focusPane = (idx: number) => {
  if (idx === layout.focused || idx >= layout.panes.length) return;
  layout = { ...layout, focused: idx };
  applyLayout();
  saveLayout();
  saveTabs();
  renderChrome();
};
const showInFocusedPane = (sid: string) => setLayout(showSession(layout, sid), true);

const startDividerDrag = (e: PointerEvent) => {
  if (e.button !== 0) return;
  e.preventDefault();
  divider.setPointerCapture(e.pointerId);
  const vertical = effectiveOrientation(layout.orientation, panesEl.clientWidth) === 'row';
  const start = { pos: vertical ? e.clientX : e.clientY, ratio: clampRatio(layout.ratio, totalPx()) };
  divider.classList.add('drag');
  const move = (ev: PointerEvent) => {
    layout = { ...layout, ratio: ratioFromDrag(start.ratio, (vertical ? ev.clientX : ev.clientY) - start.pos, totalPx()) };
    applyLayout();
  };
  const end = () => {
    divider.classList.remove('drag');
    divider.removeEventListener('pointermove', move);
    divider.removeEventListener('pointerup', end);
    divider.removeEventListener('pointercancel', end);
    saveLayout();
    sendResize();
  };
  divider.addEventListener('pointermove', move);
  divider.addEventListener('pointerup', end);
  divider.addEventListener('pointercancel', end);
};
const dividerKey = (e: KeyboardEvent) => {
  const vertical = effectiveOrientation(layout.orientation, panesEl.clientWidth) === 'row';
  const toStart = vertical ? 'ArrowLeft' : 'ArrowUp';
  const toEnd = vertical ? 'ArrowRight' : 'ArrowDown';
  if (e.key === toStart || e.key === toEnd) layout = { ...layout, ratio: nudgeRatio(clampRatio(layout.ratio, totalPx()), e.key === toStart ? -1 : 1, totalPx()) };
  else if (e.key === 'Home') layout = { ...layout, ratio: 0.5 };
  else return;
  e.preventDefault();
  applyLayout();
  saveLayout();
  sendResize();
};

const openSession = async (cwd: string | null | undefined): Promise<string | null> => {
  const r = await call<All & { error?: string }>('POST', '/sessions', { cwd: cwd ?? undefined });
  if (r.status === 409) { toast(r.json?.error ?? 'Too many tabs open.', 4000); return null; }
  if (r.status !== 200 || !r.json?.sessionId) { toast(r.json?.error ?? `Could not open a tab (HTTP ${r.status})`, 3500); return null; }
  syncAll(r.json, true);
  return r.json.sessionId;
};
const openTab = async (cwd: string | null | undefined) => {
  const sid = await openSession(cwd);
  if (sid && tabs.has(sid)) showInFocusedPane(sid);
};

/** Split: the second pane gets the most recent session that is not shown yet, or a new one if there is only one session. */
const split = async (o: Orientation) => {
  if (isSplit(layout)) { setLayout(splitLayout(layout, o, layout.panes[1]!)); return; } // only the arrangement changes
  let sid = splitPick(layout, [...tabs.keys()]);
  if (!sid) sid = await openSession(focusedTab()?.snap?.cwd ?? directory);
  if (sid && tabs.has(sid)) setLayout(splitLayout(layout, o, sid), true);
};

// ---- renaming, tab strip, closing -------------------------------------------------------------------------------------

const startRename = (tab: Tab) => {
  const input = el('input', 'tedit');
  input.value = tabName(tab);
  input.maxLength = 40;
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Tab name');
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    if (commit) {
      const n = normalizeName(input.value);
      if (n) names.set(tab.id, n); else names.delete(tab.id); // empty = back to the folder name
      saveTabs();
    }
    input.remove();
    tab.label.style.display = '';
    renderChrome();
    focusedPane().ta.focus();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  tab.label.style.display = 'none';
  tab.label.after(input);
  input.focus();
  input.select();
};

const renderTabs = () => {
  const order = [...tabs.values()];
  order.forEach((tab, i) => { // keep the DOM in service order without touching a tab that is being renamed
    if (tabsBar.children[i] !== tab.btn) tabsBar.insertBefore(tab.btn, tabsBar.children[i] ?? plusGroup);
  });
  const focused = focusedSession(layout);
  for (const tab of order) {
    const st = tabState([...tab.blocks.values()].map((b) => b.meta));
    const name = tabName(tab);
    tab.label.textContent = name;
    tab.btn.title = `${name}${tab.snap ? ` — ${short(tab.snap.cwd)}` : ''}${st.busy ? ' (running)' : st.failed ? ' (last command failed)' : ''}`;
    tab.btn.classList.toggle('active', tab.id === focused);
    tab.btn.classList.toggle('shown', tab.id !== focused && layout.panes.includes(tab.id)); // visible in the other pane
    tab.btn.setAttribute('aria-selected', String(tab.id === focused));
    tab.btn.classList.toggle('dead', tab.snap?.state === 'dead');
    tab.stat.className = `tstat${st.busy ? ' busy' : st.failed ? ' failed' : ''}`;
    tab.stat.innerHTML = st.busy ? '<span class="spin"></span>' : st.failed ? '<i class="dot"></i>' : '';
  }
  const full = tabs.size >= maxSessions;
  plusGroup.querySelectorAll('button[data-new]').forEach((b) => b.classList.toggle('atlimit', full));
  const split = isSplit(layout);
  unsplitBtn.style.display = split ? '' : 'none';
  splitRightBtn.classList.toggle('on', split && layout.orientation === 'row');
  splitBelowBtn.classList.toggle('on', split && layout.orientation === 'column');
  splitRightBtn.title = split ? 'Side by side' : 'Split to the right';
  splitBelowBtn.title = split ? 'One above the other' : 'Split below';
};

const hideConfirm = () => { confirmFor = null; confirmBar.style.display = 'none'; };
// An inline question (a sandboxed frame may not be allowed window.confirm). It never closes anything by itself.
const showConfirm = (tab: Tab) => {
  confirmFor = tab.id;
  (confirmBar.querySelector('.q') as HTMLElement).textContent = `“${tabName(tab)}” is still running a command. Closing the tab stops it.`;
  confirmBar.style.display = '';
};
const askClose = (tab: Tab) => {
  if (isBusy(tab)) showConfirm(tab);
  else void closeTab(tab, false);
};

const closeTab = async (tab: Tab, force: boolean) => {
  hideConfirm();
  const r = await call<All & { error?: string; busy?: boolean }>('POST', '/close', { sessionId: tab.id, force });
  // The service says it is running (the panel was a moment behind): ask the user, do not try again by ourselves.
  // Only the confirmation's button closes with force.
  if (r.status === 409 && r.json?.busy) { showConfirm(tab); void refresh(); return; }
  if (r.status !== 200 || !r.json) { toast(r.json?.error ?? `Could not close the tab (HTTP ${r.status})`, 3500); return; }
  // A pane that showed it gets another session (one left = no split); nothing else is closed.
  if (layout.panes.includes(tab.id)) setLayout(afterClose(layout, tab.id, [...tabs.keys()]));
  syncAll(r.json, false);
  focusedPane().ta.focus();
};

// ---- state sync -------------------------------------------------------------

const applySnap = (tab: Tab, s: Snap, withOut: boolean) => {
  tab.snap = s;
  const seen = new Set<number>();
  for (const m of s.blocks) { seen.add(m.id); upsert(tab, m, withOut); }
  tab.initialDone = true;
  let gone = false;
  let removed = false;
  for (const id of [...tab.blocks.keys()]) {
    if (seen.has(id)) continue;
    removed = true;
    const vb = tab.blocks.get(id)!;
    vb.pending.cancel();
    vb.flt.dispose(); vb.alt?.dispose(); vb.alt = null;
    pendingFlush.delete(vb);
    vb.el.remove();
    tab.blocks.delete(id);
    touchHistory();
    if (tab.selected === id) tab.selected = null;
    if (tab.fold.delete(id)) gone = true;
  }
  if (gone) saveFold();
  if (removed) blocksGone(tab);
  tab.order = [...tab.blocks.keys()].sort((a, b) => a - b);
  emptyState(tab);
  if (tab.stick) scrollEnd(tab);
};

/** Brings the panel in line with the service's list of sessions (open, close, state of each). */
const syncAll = (p: All, withOut: boolean) => {
  if (bootKnown && p.boot !== run) { // the service restarted
    if ((p.store ?? p.boot) === boot) {
      // It brought back the state it had saved: same tab ids, same block ids. Our names, layout and folds still apply; only
      // the tabs are rebuilt from what the service lists (what we had on screen may be newer than what reached the disk).
      const keepNames = new Map(names);
      savedFolds = new Map([...tabs.values()].map((t) => [t.id, t.fold]));
      savedPins = new Map([...tabs.values()].map((t) => [t.id, t.pins]));
      for (const id of [...tabs.keys()]) removeTab(id);
      names.clear();
      for (const [k, v] of keepNames) names.set(k, v);
      layoutNeedsDom = true; // the lists are new: put them in their panes again
    } else { // nothing was restored: its ids mean other sessions now
      for (const id of [...tabs.keys()]) removeTab(id);
      names.clear();
      savedFolds = new Map();
      savedPins = new Map();
      setLayout({ ...emptyLayout(), orientation: layout.orientation, ratio: layout.ratio });
      bootKnown = false;
    }
    withOut = true;
    run = p.boot;
  }
  if (!bootKnown) {
    run = p.boot;
    boot = p.store ?? p.boot;
    bootKnown = true;
    savedFolds = parseFoldAll(foldStored, boot);
    savedPins = parsePins(pinsStored, boot);
    const t = parseTabs(tabsStored, boot);
    for (const [k, v] of t.names) names.set(k, v);
    wantedActive = t.active;
    const saved = parseLayout(layoutStored, boot);
    if (saved) { layout = saved; layoutNeedsDom = true; } // checked against the sessions that really exist just below
    foldStored = undefined;
    pinsStored = undefined;
    tabsStored = undefined;
    layoutStored = undefined;
  }
  maxSessions = p.max ?? MAX_SESSIONS;
  initialId = p.initial;
  const seen = new Set<string>();
  for (const s of p.sessions) {
    seen.add(s.sessionId);
    applySnap(tabs.get(s.sessionId) ?? createTab(s.sessionId), s, withOut);
  }
  for (const id of [...tabs.keys()]) if (!seen.has(id)) removeTab(id);
  const first = [...tabs.keys()][0] ?? null;
  const fallback = wantedActive && tabs.has(wantedActive) ? wantedActive : initialId && tabs.has(initialId) ? initialId : first;
  reconcileLayout(fallback);
  if (layout.panes.length) wantedActive = null;
  renderChrome();
};

let reattaching = false;
const refresh = async () => {
  try {
    polls++;
    const r = await call<All>('GET', '/sessions');
    if (r.status !== 200 || !r.json) return;
    // A restarted service has no shell until somebody attaches: do it again instead of waiting for a reload.
    if (needsReattach({ boot: r.json.boot ?? null, count: r.json.sessions.length, idle: r.json.sessions.some((s) => s.state === 'none') }, { known: bootKnown, boot: run })) {
      if (reattaching) return;
      reattaching = true;
      try { await attach(); } finally { reattaching = false; }
      return;
    }
    syncAll(r.json, false);
  } catch { /* service may be restarting */ }
};

const attach = async () => {
  const { cols, rows } = measure();
  const r = await call<All>('POST', '/attach', { cwd: directory ?? undefined, cols, rows });
  if (r.status === 200 && r.json) {
    attached = true;
    syncAll(r.json, true);
    const rs = r.json.restore;
    if (rs && !restoreToasted && ((rs.newlyIgnored ?? rs.ignored) > 0 || rs.bad > 0)) {
      restoreToasted = true;
      toast(`${(rs.newlyIgnored ?? rs.ignored) > 0 ? `${rs.newlyIgnored ?? rs.ignored} saved tab(s) are over the limit of ${r.json.max} and were left on disk without being restored (see the (i) button). ` : ''}${rs.bad > 0 ? `${rs.bad} unreadable saved file(s) were ignored.` : ''}`.trim(), 7000);
    }
  }
};
let restoreToasted = false;

// The project folder changed. The initial session follows it only while nothing has run in it (the service decides);
// otherwise nothing moves under the user's feet, and new tabs simply use the new folder.
const follow = async (dir: string) => {
  const r = await call<{ followed: boolean; session?: Snap }>('POST', '/follow', { cwd: dir });
  const s = r.json?.session;
  if (r.status === 200 && r.json?.followed && s) {
    const tab = tabs.get(s.sessionId);
    if (tab) { applySnap(tab, s, true); renderChrome(); }
  }
};

// ---- actions ----------------------------------------------------------------

const submit = async (tab: Tab, cmd: string) => {
  if (!cmd.trim()) return;
  const r = await call<{ mode?: 'run' | 'input'; block?: Meta; error?: string }>('POST', '/submit', { cmd, sessionId: tab.id });
  if (r.status === 200 && r.json?.mode === 'run' && r.json.block) {
    tab.stick = true;
    const vb = upsert(tab, r.json.block);
    select(tab, vb.meta.id, false);
    renderChrome();
    scrollEnd(tab);
    history = [cmd, ...history.filter((h) => h !== cmd)].slice(0, 200);
    touchHistory();
    void host.storage.set('history', history as never).catch(() => undefined);
  } else if (r.status !== 200) toast(r.json?.error ?? `Could not run (HTTP ${r.status})`);
};
const interrupt = async (tab: Tab) => { await call('POST', '/input', { data: '\x03', sessionId: tab.id }); };
const setInput = (pane: Pane, text: string) => {
  pane.ta.value = text;
  autosize(pane.ta);
  pane.ta.focus();
  pane.ta.setSelectionRange(text.length, text.length);
};
// ---- a saved command in the editor: placeholders in view ---------------------------------------------------------
// The command goes into the editor as written, {{name}} and {{name=default}} left in place and highlighted behind the text (the same trick as the grey ghost
// suggestion); the first one is selected, so typing replaces it. While some are left: Tab / Shift-Tab jump between them (this is the one case where Tab
// is not completion and does not accept the ghost: that line has neither), Esc stops (the text stays), and Enter does NOT run the line: with a placeholder
// that has no value it selects it and says so; with only defaults left it writes them in and waits for a second Enter, so the owner always sees the
// final command first. Nothing is ever run by choosing, filling or Tab; nothing is quoted or escaped for the shell (what you type is what runs).

const paintSlots = (pane: Pane) => {
  const s = pane.slots;
  const text = pane.ta.value;
  const ph = s ? findPlaceholders(text, s.names) : [];
  if (!s || !ph.length) {
    pane.slots = null;
    pane.phl.style.display = 'none';
    pane.phl.replaceChildren();
    pane.slotHint.textContent = '';
    pane.hui.update();
    return;
  }
  const a = pane.ta.selectionStart ?? 0;
  const b = pane.ta.selectionEnd ?? 0;
  const parts: Node[] = [];
  let at = 0;
  for (const p of ph) {
    if (p.start > at) parts.push(document.createTextNode(text.slice(at, p.start)));
    const m = document.createElement('mark');
    m.textContent = text.slice(p.start, p.end);
    if (a === p.start && b === p.end) m.className = 'on';
    parts.push(m);
    at = p.end;
  }
  if (at < text.length) parts.push(document.createTextNode(text.slice(at)));
  pane.phl.replaceChildren(...parts);
  pane.phl.style.display = '';
  pane.phl.scrollTop = pane.ta.scrollTop;
  const names = [...new Set(ph.map((p) => p.name))];
  pane.slotHint.textContent = `Fill in ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''} · Tab next · Esc stops`;
  pane.hui.update();
};
const endSlots = (pane: Pane) => { pane.slots = null; paintSlots(pane); };
const insertSaved = (pane: Pane, c: { name: string; command: string }) => {
  const tab = tabOf(pane);
  const e = toEditorText(c.command);
  pane.ta.value = e.text;
  pane.hIdx = -1;
  autosize(pane.ta);
  pane.ta.focus();
  pane.slots = e.names.size && tab ? { names: e.names, tabId: tab.id } : null;
  const first = pane.slots ? findPlaceholders(e.text, e.names)[0] : undefined;
  if (first) pane.ta.setSelectionRange(first.start, first.end); else pane.ta.setSelectionRange(e.text.length, e.text.length);
  paintSlots(pane);
  pane.hui.update();
};
const stepSlot = (pane: Pane, dir: 1 | -1) => {
  const s = pane.slots;
  if (!s) return;
  const t = stepPlaceholder(findPlaceholders(pane.ta.value, s.names), pane.ta.selectionStart ?? 0, pane.ta.selectionEnd ?? 0, dir);
  if (!t) { endSlots(pane); return; }
  pane.ta.setSelectionRange(t.start, t.end);
  paintSlots(pane);
};
/** True when Enter may run the line. Otherwise it explains (a toast) and leaves the line for the owner. */
const slotGate = (pane: Pane): boolean => {
  const s = pane.slots;
  if (!s) return true;
  const tab = tabOf(pane);
  const text = pane.ta.value;
  const ph = findPlaceholders(text, s.names);
  if (!tab || tab.id !== s.tabId || !ph.length) { endSlots(pane); return true; }
  const r = fillDefaults(text, s.names);
  if (r.open.length) {
    const t = ph.find((p) => r.open.includes(p.name))!;
    pane.ta.setSelectionRange(t.start, t.end);
    paintSlots(pane);
    toast(`Fill in ${r.open.slice(0, 3).map((n) => `{{${n}}}`).join(', ')} first (Tab jumps to the next one)`, 3200);
    return false;
  }
  pane.ta.value = r.text; // only defaults were left: they are written in, and the owner presses Enter again on what is now plainly in the editor
  autosize(pane.ta);
  pane.ta.setSelectionRange(r.text.length, r.text.length);
  endSlots(pane);
  toast(`Defaults filled in (${r.filled}): check the command, Enter runs it`, 3200);
  return false;
};
const clearBlocks = async (tab: Tab) => { const r = await call<Snap>('POST', '/clear', { sessionId: tab.id }); if (r.json?.blocks) applySnap(tab, r.json, false); renderChrome(); };
const restart = async (tab: Tab, shell?: string) => {
  const cwd = tab.id === initialId ? directory ?? tab.snap?.cwd : tab.snap?.cwd;
  const r = await call<Snap>('POST', '/restart', { sessionId: tab.id, cwd, shell });
  if (r.json?.blocks) {
    for (const vb of tab.blocks.values()) { vb.pending.cancel(); vb.flt.dispose(); vb.alt?.dispose(); vb.alt = null; pendingFlush.delete(vb); vb.el.remove(); }
    tab.blocks.clear();
    touchHistory();
    tab.initialDone = false;
    applySnap(tab, r.json, true);
    blocksGone(tab);
    renderChrome();
  }
};

// ---- chrome (bar, banners, editors) -----------------------------------------

const autosize = (ta: HTMLTextAreaElement) => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, window.innerHeight * 0.4)}px`; };
const renderDiag = () => {
  const d = document.querySelector('pre.diag') as HTMLElement | null;
  if (!d) return;
  d.style.display = showDiag ? '' : 'none';
  if (!showDiag) return;
  const snap = focusedTab()?.snap;
  d.textContent = JSON.stringify({
    panel: { events, polls, lastEventAgoMs: lastEvent ? Date.now() - lastEvent : null, clipboardLastMethod: clipMethod, directory, tabs: tabs.size, layout },
    service: snap ? { sessionId: snap.sessionId, shell: snap.shell, state: snap.state, cwd: snap.cwd, busy: snap.busy, ...snap.diag } : null,
  }, null, 2);
};

// ---- the git line ---------------------------------------------------------------------------------------------------------------
// Asked of the service (GET /git: `git status` in the shell's current folder, 1 s limit, cached 2 s), never while a command runs in the tab
// (it would compete with the owner's own git for locks), after each finished command, when the folder or the tab changes, and when the
// panel gets focus. Debounced; an answer that is not the latest is dropped. Outside a repository, or on any failure, nothing is shown.
const paintGit = (pane: Pane, a: GitAnswer | null) => {
  const g = pane.gitEl;
  g.replaceChildren();
  if (!a || !a.repo) { g.style.display = 'none'; g.removeAttribute('title'); return; }
  const part = (cls: string, text: string) => { const sp = document.createElement('span'); sp.className = cls; sp.textContent = text; g.append(sp); }; // textContent only: a branch name is never HTML
  part('g-branch', `⎇ ${branchLabel(a)}`);
  const more = a.truncated ? '+' : '';
  if (a.modified) part('g-mod', `!${a.modified}${more}`);
  if (a.untracked) part('g-new', `?${a.untracked}${more}`);
  if (a.conflicts) part('g-conf', `✖${a.conflicts}${more}`);
  if (a.ahead) part('g-ahead', `↑${a.ahead}`);
  if (a.behind) part('g-behind', `↓${a.behind}`);
  g.title = gitTitle(a);
  g.style.display = '';
  // From now on this pane keeps the height the line needs, so going in and out of repositories does not move what is above the editor
  // (the first time a repository is shown the line makes the strip taller once; hiding it would otherwise do it again each time).
  const h = pane.ctx.offsetHeight;
  if (h > pane.ctxMin) { pane.ctxMin = h; pane.ctx.style.minHeight = `${h}px`; }
};
const fetchGit = async (pane: Pane) => {
  const tab = tabOf(pane);
  if (!gitOn || !tab || isBusy(tab)) return;
  const mine = ++pane.gitSeq;
  const sid = tab.id;
  let answer: GitAnswer | null = null;
  try {
    const r = await Promise.race([call<GitAnswer>('GET', `/git?sessionId=${encodeURIComponent(sid)}`), new Promise<null>((res) => setTimeout(() => res(null), 2500))]);
    if (r && r.status === 200 && r.json && typeof r.json.repo === 'boolean') answer = r.json;
  } catch { /* the service is restarting: no line */ }
  if (mine !== pane.gitSeq || tabOf(pane)?.id !== sid || !gitOn) return;
  paintGit(pane, answer);
};
/** The line of this pane may be out of date: ask again soon (`force`), or only when the session or folder it shows has changed. */
const gitWant = (pane: Pane, force: boolean) => {
  const tab = tabOf(pane);
  const s = tab?.snap ?? null;
  const key = gitOn && tab && s && s.state === 'ready' ? `${tab.id}|${s.cwd}` : '';
  if (key !== pane.gitKey) {
    pane.gitKey = key;
    force = true;
    pane.gitSeq++; // whatever was on its way is about something else now
    if (!key) paintGit(pane, null);
  }
  if (!force || !key) return;
  clearTimeout(pane.gitTimer);
  pane.gitTimer = setTimeout(() => { void fetchGit(pane); }, 250);
};
const gitRefreshTab = (id: string) => { for (const pane of paneEls) if (tabOf(pane)?.id === id) gitWant(pane, true); };
const gitRefreshAll = () => { for (const pane of paneEls) gitWant(pane, true); };

const renderChromeAlts = () => { refitAlts(); };
const renderChrome = () => {
  const ftab = focusedTab();
  const fs = ftab?.snap ?? null;
  const live = document.querySelector('.live') as HTMLElement;
  const fresh = lastEvent && Date.now() - lastEvent < 15_000;
  live.className = `live ${!fs || fs.state === 'dead' ? 'bad' : fresh ? 'on' : 'warn'}`;
  live.title = !fs ? 'Connecting…' : fs.state === 'dead' ? 'Shell ended' : fresh ? 'Live (service events)' : 'Polling (no service events seen yet)';
  (document.querySelector('.chip') as HTMLElement).textContent = fs ? tail(short(fs.cwd)) : '';
  (document.querySelector('.chip') as HTMLElement).title = fs ? fs.cwd : '';
  const sel = document.querySelector('select') as HTMLSelectElement;
  if (fs?.shells?.length) for (const o of [...sel.options]) o.hidden = o.disabled = !fs.shells.includes(o.value); // (only the shells this machine has: a pod image may have no zsh)
  sel.value = fs?.shell ?? fs?.shells?.[0] ?? 'zsh';
  const split = isSplit(layout);
  for (const pane of paneEls) {
    const tab = tabOf(pane);
    const s = tab?.snap ?? null;
    pane.banner.style.display = s && s.state === 'dead' ? '' : 'none';
    pane.bannerMsg.textContent = s?.error || 'The shell ended.';
    const busy = tab ? isBusy(tab) : false;
    pane.box.classList.toggle('busy', busy);
    pane.ta.placeholder = !s ? 'Connecting…' : s.state === 'starting' ? 'Starting shell…' : s.state === 'dead' ? 'Shell ended — restart it from the banner' : busy ? 'Running… type here to send input to the program' : 'Type a command  ·  ⏎ run  ·  ⇧⏎ new line';
    pane.ta.disabled = !s || s.state === 'dead';
    pane.go.innerHTML = icon('enter');
    pane.go.title = busy ? 'Send as input' : 'Run';
    (pane.ctx.querySelector('.hint') as HTMLElement).textContent = busy ? 'Ctrl-C interrupts' : '';
    gitWant(pane, false);
    if (pane.sui.isOpen() && pane.searchTab !== (tab?.id ?? null)) { pane.searchTab = tab?.id ?? null; pane.sui.tabChanged(); }
    pane.hui.refresh(); // the ghost depends on the history, on busy and on the text; the Ctrl-R list on the history
    pane.phead.style.display = split && tab ? '' : 'none';
    if (split && tab) {
      (pane.phead.querySelector('.pn') as HTMLElement).textContent = tabName(tab);
      (pane.phead.querySelector('.pc') as HTMLElement).textContent = s ? tail(short(s.cwd)) : '';
    }
  }
  renderTabs();
  renderFoldAll();
  renderDiag();
  renderChromeAlts(); // (a tab that was just shown: its terminal is fitted to the room it has now)
  markSeen(); // (a tab that was just put in a pane is looked at now)
};

// ---- measuring --------------------------------------------------------------

const measure = () => {
  const m = document.querySelector('#measure') as HTMLElement;
  const w = m.getBoundingClientRect().width / 20 || 7.5;
  // One size for every shell: the narrowest and shortest pane that is on screen.
  const hosts = paneEls.slice(0, Math.max(1, layout.panes.length)).map((p) => p.host);
  const width = Math.min(...hosts.map((h) => h.clientWidth || panesEl.clientWidth));
  const height = Math.min(...hosts.map((h) => h.clientHeight || panesEl.clientHeight));
  const avail = Math.max(200, width - 20 - 3 - 29 - 10 - 15);
  return { cols: Math.max(30, Math.floor(avail / w)), rows: Math.max(10, Math.floor(height / 20)) };
};
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
const sendResize = () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (attached) void call('POST', '/resize', measure()); }, 250); // one panel width: the service applies it to every shell
};

// ---- panel settings (small menu) ---------------------------------------------

let syncMenu = () => {};
const refreshHistoryUi = () => { for (const pane of paneEls) pane.hui.refresh(); };
/** Asks the service for the shell's history file of the focused tab (read only). An unavailable file is an inert answer, not an error. */
const loadHistfile = async () => {
  if (!histfile.enabled) return;
  const tab = focusedTab();
  if (!tab) { histfile = { ...histfile, status: 'unavailable', reason: 'cannot be read yet (no tab)' }; syncMenu(); return; }
  histfile = { ...histfile, status: 'loading' };
  syncMenu();
  try {
    const r = await call<{ available: boolean; reason: string; source: string; entries: string[]; truncated: boolean }>('GET', `/histfile?sessionId=${encodeURIComponent(tab.id)}`);
    if (!histfile.enabled) return; // turned off while reading
    if (r.status === 200 && r.json?.available) histfile = { ...histfile, status: 'ok', reason: '', source: r.json.source, entries: r.json.entries, truncated: r.json.truncated, at: Date.now() };
    else histfile = { ...histfile, status: 'unavailable', reason: r.json?.reason ?? `answered HTTP ${r.status}`, source: r.json?.source ?? '', entries: [], at: Date.now() };
  } catch { histfile = { ...histfile, status: 'unavailable', reason: 'could not be reached', entries: [], at: Date.now() }; }
  touchHistory(); syncMenu(); refreshHistoryUi();
};
const buildMenu = () => {
  const menu = el('div', 'menu',
    '<label class="row"><input type="checkbox" class="auto-on"> Collapse successful blocks automatically</label>'
    + '<label class="row sub">when longer than <input type="number" class="auto-n" min="1" max="100000" step="1"> lines</label>'
    + '<p class="hint">Off by default. Applies to blocks that finish from now on; failed or running blocks stay open, and a block you opened by hand is left alone.</p>'
    + '<hr>'
    + '<label class="row"><input type="checkbox" class="hist-on"> Also use the shell’s history file for Ctrl-R and suggestions</label>'
    + '<p class="hint hist-status"></p>'
    + '<hr>'
    + '<label class="row">Notify when a command ends after <select class="notify-after">'
    + '<option value="0">never (off)</option><option value="3">3 s</option><option value="10">10 s</option><option value="30">30 s</option><option value="60">1 min</option><option value="300">5 min</option></select></label>'
    + '<p class="hint">When the panel is not what you are looking at (hidden, or without focus) or the command ran in a tab that is not shown: a toast with the command, ✓/✕ and how long it took (never its output), and a count on the panel’s icon until you look at it. Needs the panel to be running; see the README.</p>'
    + '<label class="row"><input type="checkbox" class="compact-on"> Compact blocks (one-line headers, less padding)</label>'
    + '<p class="hint">Same information, less room: the folder and a long command move to the header\u2019s tooltip.</p>'
    + '<label class="row"><input type="checkbox" class="git-on"> Show the git branch and state above the editor</label>'
    + '<p class="hint">Runs <code>git status</code> (read only, no locks, 1 s limit) in the folder of the tab, only when no command is running. Off = git is never run.</p>');
  menu.style.display = 'none';
  const on = menu.querySelector('.auto-on') as HTMLInputElement;
  const n = menu.querySelector('.auto-n') as HTMLInputElement;
  const hon = menu.querySelector('.hist-on') as HTMLInputElement;
  const hst = menu.querySelector('.hist-status') as HTMLElement;
  const nsel = menu.querySelector('.notify-after') as HTMLSelectElement;
  const gon = menu.querySelector('.git-on') as HTMLInputElement;
  const cmp = menu.querySelector('.compact-on') as HTMLInputElement;
  syncMenu = () => {
    nsel.value = [0, 3, 10, 30, 60, 300].includes(notifyPrefs.afterSec) ? String(notifyPrefs.afterSec) : '10';
    gon.checked = gitOn;
    cmp.checked = compact;
    on.checked = auto.enabled; n.value = String(auto.minLines); n.disabled = !auto.enabled;
    hon.checked = histfile.enabled;
    hst.textContent = !histfile.enabled ? 'Off by default. When on, the service reads your shell’s history file (~/.zsh_history or ~/.bash_history; $HISTFILE if it is set where the service runs), read only, and only to fill this list: nothing is copied, saved or sent.'
      : histfile.status === 'loading' ? 'Reading…'
      : histfile.status === 'ok' ? `Reading ${histfile.source}: ${histfile.entries.length.toLocaleString('en-US')} commands${histfile.truncated ? ' (only the most recent part of a big file)' : ''}.`
      : `Not used: ${histfile.source || 'the history file'} ${histfile.reason || 'is not available'}. Nothing is broken; it works again if the file appears.`;
  };
  hon.addEventListener('change', () => {
    histfile = { ...histfile, enabled: hon.checked, status: hon.checked ? 'loading' : 'off', entries: hon.checked ? histfile.entries : [] };
    touchHistory(); syncMenu(); refreshHistoryUi();
    void host.storage.set('histfile1', { v: 1, on: hon.checked } as never).catch(() => undefined);
    if (hon.checked) void loadHistfile();
  });
  nsel.addEventListener('change', () => {
    notifyPrefs = parseNotifyPrefs({ v: 1, afterSec: Number(nsel.value) });
    if (notifyPrefs.afterSec === 0) notifier.seen(null); // off: nothing waits to be seen
    void host.storage.set('notify1', serializeNotifyPrefs(notifyPrefs) as never).catch(() => undefined);
  });
  cmp.addEventListener('change', () => {
    compact = cmp.checked;
    applyCompact();
    void host.storage.set(COMPACT_KEY, serializeCompact(compact) as never).catch(() => undefined);
  });
  gon.addEventListener('change', () => {
    gitOn = gon.checked;
    void host.storage.set('git1', { v: 1, on: gitOn } as never).catch(() => undefined);
    for (const pane of paneEls) { pane.gitKey = '\u0000'; gitWant(pane, true); } // off: the line goes and no git runs; on: asked now
  });
  const change = () => {
    auto = normalizeAuto({ enabled: on.checked, minLines: Number(n.value) });
    syncMenu();
    void host.storage.set('collapseAuto', auto as never).catch(() => undefined);
  };
  on.addEventListener('change', change);
  n.addEventListener('change', change);
  syncMenu();
  return menu;
};

// ---- build the page ---------------------------------------------------------

/** One pane: a slim header (only while split), the dead-shell banner, the list of its session, and its own editor. */
const makePane = (idx: number): Pane => {
  const pel = el('div', 'pane');
  const phead = el('div', 'phead', '<span class="pn"></span><span class="pc"></span>');
  const banner = el('div', 'banner', '<span></span>');
  const bannerMsg = banner.querySelector('span') as HTMLElement;
  const bannerBtn = el('button', 'tbtn', 'Restart');
  bannerBtn.type = 'button';
  banner.append(bannerBtn);
  banner.style.display = 'none';
  const host = el('div', 'plist');
  const ctx = el('div', 'ctx', '<span class="gitline" style="display:none"></span><span class="hint"></span><span class="slothint"></span><span class="ghosthint"></span>');
  const box = el('div', 'box');
  const edit = el('div', 'edit'); // the textarea and, behind it, the ghost suggestion
  const ta = el('textarea');
  ta.rows = 1;
  ta.spellcheck = false;
  ta.autocapitalize = 'off';
  ta.setAttribute('autocorrect', 'off');
  ta.setAttribute('aria-label', 'Command');
  const go = el('button', 'go');
  go.type = 'button';
  edit.append(ta);
  box.append(edit, go);
  const composer = el('div', 'composer');
  composer.append(ctx, box);
  pel.append(phead, banner, host, composer);
  const hui = attachHistoryUi({
    getHistory: allHistory,
    isBusy: () => { const t = tabOf(pane); return (t ? isBusy(t) : false) || pane.cui.isOpen() || pane.sp.isOpen() || !!pane.slots; }, // (no ghost while the completion menu or the palette is open, or while placeholders are being filled in)
    isBrowsing: () => pane.hIdx >= 0,
    onReplaced: () => { autosize(ta); pane.hIdx = -1; endSlots(pane); },
    onOpen: () => { if (histfile.enabled && Date.now() - histfile.at > 30_000) void loadHistfile(); },
    pane: pel, composer, ta, ghostHint: ctx.querySelector('.ghosthint') as HTMLElement, paneIndex: idx,
  });
  const cui = attachCompletionUi({
    ta, pane: pel, composer, paneIndex: idx,
    sessionId: () => tabOf(pane)?.id ?? null,
    isBusy: () => { const t = tabOf(pane); return t ? isBusy(t) : false; },
    blocked: () => hui.isOpen() || pane.sp.isOpen(),
    request: requestComplete,
    onReplaced: () => { autosize(ta); pane.hIdx = -1; hui.update(); },
    onToggle: () => hui.update(),
  });
  const sui = attachPaneSearch({
    after: phead,
    blocks: () => [...(tabOf(pane)?.blocks.values() ?? [])].map((vb) => ({ id: vb.meta.id, count: vb.view.lineCount(), lineAt: (i: number) => vb.view.lineText(i) })),
    show: (r) => markHits(pane, r),
    goto: (hit) => gotoHit(pane, hit),
  });
  const sp = attachSavedUi({
    pane: pel, composer, ta, paneIndex: idx,
    state: () => savedState,
    reload: loadSaved,
    save: saveSaved,
    del: deleteSaved,
    choose: (c) => insertSaved(pane, c),
    onToggle: (open) => { if (open) { hui.close(); cui.close(); } hui.update(); }, // (the editor's other popups close; the ghost hides while the palette is open)
  });
  const phl = el('div', 'ghost phl'); // behind the textarea's text, like the ghost: the placeholders of a saved command, highlighted
  phl.setAttribute('aria-hidden', 'true');
  phl.style.display = 'none';
  edit.insertBefore(phl, ta);
  const pane: Pane = { idx, el: pel, phead, banner, bannerMsg, host, ctx, box, ta, go, hIdx: -1, hDraft: '', hui, cui, sui, sp, slots: null, phl, slotHint: ctx.querySelector('.slothint') as HTMLElement, searchTab: null, marked: new Set(), curHit: null, gitEl: ctx.querySelector('.gitline') as HTMLElement, ctxMin: 0, gitKey: '', gitSeq: 0, gitTimer: undefined };

  // The pane the user touches is the focused one: where ⌘↑/⌘↓, ⌘⇧C, ⌘K and Ctrl-C go. (Typing in an editor focuses it too.)
  pel.addEventListener('mousedown', () => focusPane(idx), true);
  pel.addEventListener('focusin', () => focusPane(idx));
  bannerBtn.addEventListener('click', () => { const t = tabOf(pane); if (t) void restart(t); });
  phead.addEventListener('click', () => focusPane(idx));

  const run = () => {
    const t = tabOf(pane);
    const v = pane.ta.value;
    if (!t || !v.trim()) return;
    if (!slotGate(pane)) return; // placeholders left from a saved command: not yet
    pane.ta.value = '';
    pane.hIdx = -1;
    autosize(pane.ta);
    endSlots(pane);
    void submit(t, v);
  };
  go.addEventListener('mousedown', (e) => e.preventDefault());
  go.addEventListener('click', run);
  ta.addEventListener('input', () => { autosize(ta); pane.hIdx = -1; paintSlots(pane); });
  ta.addEventListener('scroll', () => { phl.scrollTop = ta.scrollTop; });
  document.addEventListener('selectionchange', () => { if (pane.slots && document.activeElement === ta) paintSlots(pane); });
  // A value pasted (or dropped) into a placeholder must not smuggle in a line break or a control character: that would run as a second command.
  ta.addEventListener('beforeinput', (e) => {
    if (!pane.slots) return;
    const t = e.inputType;
    if (t !== 'insertFromPaste' && t !== 'insertFromDrop' && t !== 'insertFromYank') return;
    const bad = checkValue(e.dataTransfer?.getData('text/plain') ?? e.data ?? '');
    if (bad) { e.preventDefault(); toast(`${valueMessage(bad)} Nothing was inserted.`, 4200); }
  });
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const mod = e.metaKey || e.ctrlKey;
    const tab = tabOf(pane); // always THIS pane's session: typing here never reaches the other pane's shell
    if (pane.slots && e.key === 'Tab' && !mod && !e.altKey) { e.preventDefault(); stepSlot(pane, e.shiftKey ? -1 : 1); return; } // placeholders left: Tab walks through them
    if (pane.slots && e.key === 'Escape') { e.preventDefault(); endSlots(pane); return; } // stop filling in (the text stays)
    if (pane.cui.isOpen() && pane.cui.handleKeydown(e)) return; // an open completion menu has the keys (↑ ↓ Tab Enter Esc) before anything else
    if (pane.hui.handleKeydown(e)) return; // Ctrl-R (history search), and → / Tab accepting a visible ghost suggestion
    if (pane.cui.handleKeydown(e)) return; // Tab with no ghost to accept: completion (a key that is not Tab only cancels a request in flight)
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); run(); return; }
    if (e.key === 'ArrowUp' && (e.metaKey || e.altKey)) { e.preventDefault(); if (tab) moveSelection(tab, -1); return; }
    if (e.key === 'ArrowDown' && (e.metaKey || e.altKey)) { e.preventDefault(); if (tab) moveSelection(tab, 1); return; }
    if (e.key === 'ArrowUp' && !e.shiftKey && ta.selectionStart === 0 && ta.selectionEnd === 0 && history.length) {
      e.preventDefault();
      if (pane.hIdx === -1) pane.hDraft = ta.value;
      pane.hIdx = Math.min(history.length - 1, pane.hIdx + 1);
      setInput(pane, history[pane.hIdx]!);
      ta.setSelectionRange(0, 0);
      return;
    }
    if (e.key === 'ArrowDown' && !e.shiftKey && pane.hIdx >= 0 && ta.selectionStart === ta.value.length) {
      e.preventDefault();
      pane.hIdx -= 1;
      setInput(pane, pane.hIdx === -1 ? pane.hDraft : history[pane.hIdx]!);
      return;
    }
    if (e.key === 'c' && e.ctrlKey && !e.metaKey && ta.selectionStart === ta.selectionEnd) {
      e.preventDefault();
      if (tab && isBusy(tab)) void interrupt(tab); else { ta.value = ''; autosize(ta); endSlots(pane); } // Ctrl-C goes to this pane's session only
      return;
    }
    if (e.key === 'k' && mod) { e.preventDefault(); if (tab) void clearBlocks(tab); return; }
    if (e.key === 'Escape') { if (tab) select(tab, null); return; }
    if (e.key === 'Tab') e.preventDefault(); // nothing to complete (or a program is running): do not move the focus away, never insert a Tab
  });
  return pane;
};

const build = () => {
  const bar = el('div', 'bar');
  const shellSel = el('select', 'tbtn');
  shellSel.innerHTML = '<option value="zsh">zsh</option><option value="bash">bash</option>';
  shellSel.title = 'Shell of the focused tab (restarts it)';
  shellSel.addEventListener('change', () => { const t = focusedTab(); if (t) void restart(t, shellSel.value); });
  const infoBtn = tbtn('info', 'Diagnostics', () => { showDiag = !showDiag; renderDiag(); });
  const clearBtn = tbtn('trash', 'Clear finished blocks  (⌘K)', () => { const t = focusedTab(); if (t) void clearBlocks(t); });
  const restartBtn = tbtn('replay', 'Restart the focused tab’s shell', () => { const t = focusedTab(); if (t) void restart(t); });
  const findBtn = tbtn('search', 'Find in the blocks of this tab (no keyboard shortcut: ⌘F belongs to the app)', () => { const p = focusedPane(); if (p.sui.isOpen()) p.sui.close(); else { p.searchTab = focusedTab()?.id ?? null; p.sui.open(); } });
  const savedBtn = tbtn('bookmark', 'Saved commands (no keyboard shortcut: ⌘P belongs to the app)', () => focusedPane().sp.openList());
  savedBtn.dataset.savedOpen = '1';
  foldAllBtn = tbtn('foldall', 'Collapse all blocks', () => { const t = focusedTab(); if (t) setAll(t, [...t.blocks.values()].some((b) => !b.collapsed)); });
  const menu = buildMenu();
  const gearBtn = tbtn('sliders', 'Panel settings', () => { menu.style.display = menu.style.display === 'none' ? '' : 'none'; });
  document.addEventListener('mousedown', (e) => {
    if (menu.style.display !== 'none' && !menu.contains(e.target as Node) && !gearBtn.contains(e.target as Node)) menu.style.display = 'none';
  });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { menu.style.display = 'none'; focusedPane().ta.focus(); } });
  bar.append(el('span', 'live'), el('span', 'title', 'Termblocks'), shellSel, el('span', 'chip grow'), infoBtn, savedBtn, findBtn, foldAllBtn, gearBtn, clearBtn, restartBtn);

  // Tab strip: one tab per shell, then "+" (project folder), "duplicate" (this tab's folder) and the split controls.
  const strip = el('div', 'tabstrip');
  tabsBar = el('div', 'tabs');
  tabsBar.setAttribute('role', 'tablist');
  plusGroup = el('div', 'tabplus');
  const plus = tbtn('plus', 'New tab in the project folder', () => { void openTab(directory); });
  const dup = tbtn('dup', 'New tab in the focused tab’s folder', () => { void openTab(focusedTab()?.snap?.cwd ?? directory); });
  plus.dataset.new = '1';
  dup.dataset.new = '1';
  splitRightBtn = tbtn('splitr', 'Split to the right', () => { void split('row'); });
  splitBelowBtn = tbtn('splitb', 'Split below', () => { void split('column'); });
  unsplitBtn = tbtn('unsplit', 'Undo the split (no tab is closed)', () => { setLayout(unsplit(layout), true); });
  unsplitBtn.style.display = 'none';
  plusGroup.append(plus, dup, el('span', 'tsep'), splitRightBtn, splitBelowBtn, unsplitBtn);
  tabsBar.append(plusGroup);
  strip.append(tabsBar);
  confirmBar = el('div', 'confirm', '<span class="q"></span>');
  const yes = el('button', 'tbtn danger', 'Stop and close');
  const no = el('button', 'tbtn', 'Cancel');
  yes.type = 'button'; no.type = 'button';
  yes.addEventListener('click', () => { const t = confirmFor ? tabs.get(confirmFor) : undefined; if (t) void closeTab(t, true); else hideConfirm(); });
  no.addEventListener('click', hideConfirm);
  confirmBar.append(yes, no);
  confirmBar.style.display = 'none';

  const diag = el('pre', 'diag');
  diag.style.display = 'none';

  // The panes, and the divider between them (a separator that can be dragged or moved with the arrow keys).
  panesEl = el('div');
  panesEl.id = 'panes';
  paneEls.push(makePane(0), makePane(1));
  divider = el('div', 'divider');
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-label', 'Resize the two panes (arrow keys; double-click or Home for 50/50)');
  divider.setAttribute('aria-valuemin', '10');
  divider.setAttribute('aria-valuemax', '90');
  divider.setAttribute('aria-valuenow', '50');
  divider.tabIndex = 0;
  divider.addEventListener('pointerdown', startDividerDrag);
  divider.addEventListener('keydown', dividerKey);
  divider.addEventListener('dblclick', () => { layout = { ...layout, ratio: 0.5 }; applyLayout(); saveLayout(); sendResize(); });
  panesEl.append(paneEls[0]!.el, divider, paneEls[1]!.el);
  paneEls[1]!.el.style.display = 'none';
  divider.style.display = 'none';
  stash = el('div');
  stash.id = 'stash';
  stash.style.display = 'none';

  document.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement | null)?.closest?.('.altbox')) return; // inside a full-screen program every key is the program's (copy / paste are xterm's)
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
      const tab = focusedTab();
      const id = tab ? tab.selected ?? tab.order[tab.order.length - 1] : undefined;
      const vb = tab && id !== undefined ? tab.blocks.get(id) : undefined;
      if (vb) { e.preventDefault(); void copyText(outputText(vb), 'output'); }
    }
  });

  const toastEl = el('div', 'toast');
  app.replaceChildren(bar, strip, confirmBar, diag, panesEl, stash, toastEl, menu);
  for (const pane of paneEls) autosize(pane.ta);
};

// ---- start ------------------------------------------------------------------

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([p, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);
const loadPrefs = async () => {
  const get = (key: string) => withTimeout(host.storage.get(key).catch(() => undefined), 1500);
  const [saved, cfg, tabsSaved, layoutSaved, histSaved, notifySaved, gitSaved, pinsSaved, compactSaved] = await Promise.all([get(FOLD_KEY), get('collapseAuto'), get('tabs'), get('layout1'), get('histfile1'), get('notify1'), get('git1'), get(PINS_KEY), get(COMPACT_KEY)]);
  pinsStored = pinsSaved;
  compact = parseCompact(compactSaved);
  document.documentElement.classList.toggle('compact', compact);
  notifyPrefs = parseNotifyPrefs(notifySaved);
  gitOn = !(gitSaved && typeof gitSaved === 'object' && (gitSaved as { v?: unknown }).v === 1 && (gitSaved as { on?: unknown }).on === false);
  foldStored = saved;
  tabsStored = tabsSaved;
  layoutStored = layoutSaved;
  auto = normalizeAuto(cfg);
  histfile = { ...histfile, enabled: (histSaved as { on?: unknown } | undefined)?.on === true, status: (histSaved as { on?: unknown } | undefined)?.on === true ? 'loading' : 'off' };
  syncMenu();
};

let started = false;
host.onReady((ctx: HostReadyContext) => {
  applyHostReady(ctx, document.documentElement);
  document.documentElement.dataset.mode = ctx.theme.mode;
  directory = ctx.directory;
  if (started) return;
  started = true;
  build();
  renderChrome();
  void host.storage.get('history').then((h) => { if (Array.isArray(h)) history = h.filter((x): x is string => typeof x === 'string'); }).catch(() => undefined);

  host.onDirectory((d) => { directory = d; if (d && attached) void follow(d); });
  host.onServiceEvent((event) => {
    if (event.topic === 'raw') { // a full-screen program wrote something: the terminal(s) read it
      for (const it of ((event.data as { items?: { sessionId?: string; id?: number }[] } | undefined)?.items ?? [])) {
        const vb = typeof it.sessionId === 'string' ? tabs.get(it.sessionId)?.blocks.get(Number(it.id)) : undefined;
        vb?.alt?.poke();
      }
      return;
    }
    if (event.topic !== 'blocks') return;
    if (!attached) return; // the first snapshot (with the saved fold state) covers anything sent before it
    events++;
    lastEvent = Date.now();
    const data = event.data as unknown as { changes?: { sessionId: string; changed?: Meta[] }[]; sessionsChanged?: boolean };
    let unknown = !!data.sessionsChanged;
    for (const c of data.changes ?? []) {
      const tab = tabs.get(c.sessionId);
      if (!tab) { unknown = true; continue; } // a tab opened elsewhere: the list tells us
      for (const m of c.changed ?? []) upsert(tab, m);
    }
    if (unknown) void refresh();
    renderChrome();
  });
  // The panes change size with the window and when the divider moves; the service wants one width for all shells, and a
  // narrow window turns "side by side" into "one above the other".
  new ResizeObserver(() => { applyLayout(); sendResize(); refitAlts(); }).observe(panesEl);

  // The saved fold state, tab names and layout are read first, so a block never flashes open before it folds.
  void loadPrefs().then(() => attach()).then(() => loadHistfile()).then(() => loadSaved()).catch((error) => {
    toast(`Can’t reach the Termblocks service: ${error instanceof Error ? error.message : String(error)}`);
  });
  // Cheap safety net for a missed event: ONE poll lists every session (so both visible panes and the hidden tabs are
  // refreshed together): every 2 s, and every 0.5 s while a command runs in any tab.
  setInterval(() => {
    if (document.visibilityState !== 'visible' || !attached) return;
    if (anyBusy() || Date.now() - lastPoll > 2000) { lastPoll = Date.now(); void refresh(); }
  }, 500);
  // A screen must not freeze on a missed event (or a host that sends none, like the preview): while a terminal exists, ask for news twice a second, hidden or not (one tiny request).
  setInterval(() => { pokeAlts(); }, 500);
  setInterval(() => {
    for (const tab of tabs.values()) for (const vb of tab.blocks.values()) if (vb.meta.state !== 'done') vb.dur.textContent = fmt(Date.now() - vb.meta.startedAt);
  }, 250);
  // Looking at the panel again: what finished meanwhile is seen (the badge goes), and the git line is brought up to date.
  const looked = () => { markSeen(); if (panelInView()) { gitRefreshAll(); refitAlts(); pokeAlts(); } };
  document.addEventListener('visibilitychange', looked);
  window.addEventListener('focus', looked);
  document.addEventListener('pointerdown', () => { if (!notifier.unseenCount()) return; markSeen(); }, true);
  setInterval(() => { if (notifier.unseenCount()) markSeen(); }, 1000); // (focus events can be missed across an iframe boundary)
  paneEls[0]!.ta.focus();
});
