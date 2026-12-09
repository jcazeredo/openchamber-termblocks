// The editor's history helpers, one set per pane: the grey "ghost" suggestion after what is being typed, and the Ctrl-R search.
// The logic is in core/suggest.ts and core/fuzzy.ts (pure, tested); this file is only the DOM around them.
//
// - Ghost: a mirror of the textarea (same font, padding and wrapping) sits BEHIND it, transparent over the typed text and grey
//   over the rest, so it follows wrapping and scrolling. It is `position: absolute` and clipped: it never changes the height of
//   the editor, and it is not part of the textarea's value, so it can never be sent. → or Tab at the end of the line accepts it.
// - Ctrl-R: a small panel above the editor with its own search field; the text in the editor is not touched until Enter puts
//   the chosen command there (it never runs it). Esc closes and leaves the editor exactly as it was.
// Nothing here logs or sends the history anywhere.

import { createSearcher, highlightParts, type FuzzyResult, type Searcher } from '../core/fuzzy.ts';
import { ghostFor, isAcceptKey, resolveRight, resolveTab, type Suggestion } from '../core/suggest.ts';

export type HistoryUiDeps = {
  /** the history, newest first (all tabs, and the shell's history file if the owner turned that on) */
  getHistory: () => readonly string[];
  /** a command is running in this pane's tab: what is typed goes to the program, so no suggestions */
  isBusy: () => boolean;
  /** the owner is walking through the history with ↑ */
  isBrowsing: () => boolean;
  /** the editor text was replaced (accepted ghost, or a command chosen in Ctrl-R) */
  onReplaced: () => void;
  /** called when Ctrl-R opens: a chance to refresh the source */
  onOpen?: () => void;
  /** where the search panel sits (the pane), and the strip with the editor, to put the panel just above it */
  pane: HTMLElement;
  composer: HTMLElement;
  ta: HTMLTextAreaElement;
  ghostHint: HTMLElement;
  paneIndex: number;
};

export type HistoryUi = {
  /** Returns true when the key was used (Ctrl-R, or → / Tab accepting a visible ghost). */
  handleKeydown: (e: KeyboardEvent) => boolean;
  /** Recompute the ghost (call after anything that can change it: input, focus, history, busy). */
  update: () => void;
  /** Redraw the Ctrl-R results if the panel is open (the history changed meanwhile). */
  refresh: () => void;
  close: () => void;
  isOpen: () => boolean;
};

const MAX_SHOWN = 50;
/** Up to this many commands a keystroke is answered at once; with more, the search waits for the next frame (see schedule()). */
const IMMEDIATE_UP_TO = 1000;

export const attachHistoryUi = (d: HistoryUiDeps): HistoryUi => {
  const { ta } = d;
  const edit = ta.parentElement as HTMLElement; // `.edit`, created by the caller around the textarea
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  ghost.setAttribute('aria-hidden', 'true');
  const typed = document.createElement('span');
  typed.className = 'gt';
  const restEl = document.createElement('span');
  restEl.className = 'gr';
  ghost.append(typed, restEl);
  edit.insertBefore(ghost, ta);

  let composing = false;
  let current: Suggestion | null = null;

  const compute = (): Suggestion | null =>
    ghostFor({
      value: ta.value, selectionStart: ta.selectionStart ?? 0, selectionEnd: ta.selectionEnd ?? 0, composing,
      focused: document.activeElement === ta, busy: d.isBusy(), browsing: d.isBrowsing(),
    }, d.getHistory());

  const update = () => {
    current = compute();
    if (!current) { ghost.style.display = 'none'; typed.textContent = ''; restEl.textContent = ''; d.ghostHint.textContent = ''; return; }
    typed.textContent = ta.value;
    restEl.textContent = current.rest;
    ghost.style.display = '';
    ghost.scrollTop = ta.scrollTop;
    d.ghostHint.textContent = '→ or Tab accepts';
  };
  const accept = (g: Suggestion) => {
    ta.value += g.rest;
    ta.setSelectionRange(ta.value.length, ta.value.length);
    d.onReplaced();
    update();
  };

  ta.addEventListener('input', update);
  ta.addEventListener('keyup', update);
  ta.addEventListener('click', update);
  ta.addEventListener('focus', update);
  ta.addEventListener('blur', update);
  ta.addEventListener('scroll', () => { ghost.scrollTop = ta.scrollTop; });
  ta.addEventListener('compositionstart', () => { composing = true; update(); });
  ta.addEventListener('compositionend', () => { composing = false; update(); });
  document.addEventListener('selectionchange', () => { if (document.activeElement === ta) update(); });

  // ---- Ctrl-R ---------------------------------------------------------------------------------------------------------

  const panel = document.createElement('div');
  panel.className = 'hs';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Search history');
  panel.style.display = 'none';
  const listId = `hs-list-${d.paneIndex}`;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'hs-q';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = 'Search history…';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-label', 'Search the command history');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  const list = document.createElement('ul');
  list.className = 'hs-list';
  list.id = listId;
  list.setAttribute('role', 'listbox');
  const foot = document.createElement('div');
  foot.className = 'hs-foot';
  foot.setAttribute('role', 'status');
  panel.append(input, list, foot);
  d.pane.append(panel);

  let results: FuzzyResult[] = [];
  let rendered: readonly string[] | null = null; // the history list the open panel was drawn from
  let searcher: Searcher | null = null; // prepared once per history list; reuses the matches of the shorter query while typing
  let pending = false;
  let raf = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sel = 0;
  let open = false;

  const optId = (i: number) => `hs-${d.paneIndex}-${i}`;
  const paintSel = () => {
    const items = list.children;
    for (let i = 0; i < items.length; i++) {
      const on = i === sel;
      items[i]!.setAttribute('aria-selected', String(on));
      (items[i] as HTMLElement).classList.toggle('on', on);
    }
    if (results.length) { input.setAttribute('aria-activedescendant', optId(sel)); (items[sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const choose = (i: number) => {
    const r = results[i];
    if (!r) return;
    close(false);
    ta.value = r.text;
    ta.focus();
    ta.setSelectionRange(r.text.length, r.text.length);
    d.onReplaced();
    update();
  };
  const render = () => {
    const history = d.getHistory();
    if (rendered !== history || !searcher) searcher = createSearcher(history);
    rendered = history;
    results = searcher.search(input.value, MAX_SHOWN);
    sel = Math.min(sel, Math.max(0, results.length - 1));
    list.replaceChildren();
    results.forEach((r, i) => {
      const li = document.createElement('li');
      li.id = optId(i);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      const nl = r.text.indexOf('\n');
      const first = nl < 0 ? r.text : r.text.slice(0, nl);
      for (const part of highlightParts(first, r.positions.filter((p) => p < first.length))) {
        if (part.hit) { const m = document.createElement('mark'); m.textContent = part.text; li.append(m); } else li.append(document.createTextNode(part.text));
      }
      if (nl >= 0) { const more = document.createElement('span'); more.className = 'hs-more'; more.textContent = ` ⏎ +${r.text.split('\n').length - 1}`; li.append(more); }
      li.addEventListener('mousedown', (e) => e.preventDefault()); // keep the focus in the search field
      li.addEventListener('click', () => choose(i));
      li.addEventListener('mousemove', () => { if (sel !== i) { sel = i; paintSel(); } });
      list.append(li);
    });
    foot.textContent = history.length === 0 ? 'No commands yet.' : results.length === 0 ? 'No match.'
      : `${results.length}${results.length === MAX_SHOWN ? '+' : ''} of ${history.length.toLocaleString('en-US')} · ↑↓ choose · ⏎ put in the editor · Esc close`;
    panel.classList.toggle('empty', results.length === 0);
    paintSel();
  };

  const openPanel = () => {
    if (open) return;
    d.onOpen?.();
    open = true;
    const v = ta.value;
    input.value = v && !v.includes('\n') ? v : ''; // what is already typed becomes the first query
    sel = 0;
    panel.style.bottom = `${d.composer.offsetHeight + 4}px`;
    panel.style.display = '';
    input.setAttribute('aria-expanded', 'true');
    render();
    input.focus();
    input.select();
  };
  function close(refocus = true) {
    if (!open) return;
    open = false;
    pending = false;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    panel.style.display = 'none';
    input.setAttribute('aria-expanded', 'false');
    if (refocus) ta.focus(); // the editor was never touched: nothing to give back
  }

  // A big list is searched once per frame, not once per key event: typing fast does not queue up searches, and the last key
  // always wins. rAF does not run in a hidden tab, so a timer is the fallback. A small list is answered at once.
  const run = () => { if (!pending) return; pending = false; cancelAnimationFrame(raf); clearTimeout(timer); render(); };
  const schedule = () => {
    if (d.getHistory().length <= IMMEDIATE_UP_TO) { render(); return; }
    if (pending) return;
    pending = true;
    raf = requestAnimationFrame(run);
    timer = setTimeout(run, 80);
  };
  const flush = () => { if (pending) run(); }; // Enter and the arrow keys act on what the search shows now
  input.addEventListener('input', () => { sel = 0; schedule(); });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = e.key;
    // Keys that ACT on what the search shows (choose, move, close) first bring the results up to date. Typing keys (characters,
    // Backspace) must not: they only schedule, so the work is done once per frame for the last key, not once per key press.
    if (k === 'Enter' || k === 'ArrowUp' || k === 'ArrowDown' || k === 'PageUp' || k === 'PageDown' || k === 'Tab' || k === 'Escape' || (k.toLowerCase() === 'r' && e.ctrlKey)) flush();
    const move = (n: number) => { if (results.length) { sel = (sel + n + results.length) % results.length; paintSel(); } };
    if (k === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (k === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (k === 'PageDown') { e.preventDefault(); move(Math.min(8, results.length - 1 - sel) || 1); }
    else if (k === 'PageUp') { e.preventDefault(); move(-Math.min(8, sel) || -1); }
    else if (k === 'r' && e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); move(e.shiftKey ? -1 : 1); } // Ctrl-R again: the next (older) match
    else if (k === 'Enter') { e.preventDefault(); choose(sel); }
    else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (k === 'Tab') e.preventDefault(); // keep the focus here
    else return;
    e.stopPropagation();
  });
  panel.addEventListener('focusout', (e) => { if (open && !panel.contains(e.relatedTarget as Node | null)) close(false); });

  return {
    handleKeydown: (e) => {
      if (e.isComposing) return false;
      if ((e.key === 'r' || e.key === 'R') && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); openPanel(); return true; }
      if (isAcceptKey(e)) {
        const g = compute();
        const action = e.key === 'Tab' ? resolveTab(g) : resolveRight(g);
        if (action === 'accept-ghost' && g) { e.preventDefault(); accept(g); return true; }
        // 'pass' / 'native': Tab is left to what comes next (completion plugs in here); → is the normal cursor key
      }
      return false;
    },
    update,
    refresh: () => { if (open && d.getHistory() !== rendered) render(); update(); }, // redraw only when the history changed
    close: () => close(),
    isOpen: () => open,
  };
};
