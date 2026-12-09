// "Find in blocks": a bar at the top of a pane that searches the output of ALL the blocks of that pane's tab and steps through the matches.
// It is opened by a button of the top bar (no keyboard shortcut is bound: ⌘F belongs to the app, see the README), and acts on the pane that has the
// focus; each pane has its own bar and its own state, so two panes never share a search. The logic is in core/search.ts (pure, tested).
//
//   - Plain text, case-insensitive unless Aa is on, over the stored text of every block (folded ones and lines outside a block's 2000-line window too).
//   - Enter (inside the field) goes to the next match BACK in time, Shift+Enter forward; ↑ / ↓ buttons do the same. It starts at the newest match.
//     The list is capped at 500 matches ("500+").
//   - Going to a match UNFOLDS its block (without changing what is saved as its fold state) and scrolls to the line, which is highlighted; blocks that
//     contain matches are marked and show how many. A block's own filter is closed when a match inside it is visited.
//   - The results follow new output (refreshed a few times a second while it arrives) without moving the view.
// Only textContent is used for what the user typed.

import { hitsLabel, keepIndex, searchBlocks, startIndex, stepIndex, type Hit, type SearchBlock, type SearchResult } from '../core/search.ts';

export type SearchDeps = {
  /** where the bar goes: it is put right after this element */
  after: HTMLElement;
  /** the blocks of the tab this pane shows, with their stored text */
  blocks: () => SearchBlock[];
  /** the results changed: mark the blocks that have matches (null = clear every mark) */
  show: (r: SearchResult | null) => void;
  /** go to a match: unfold, scroll, highlight (null = remove the highlight) */
  goto: (hit: Hit | null) => void;
  /** the bar opened or closed */
  onToggle?: () => void;
};

export type PaneSearch = {
  bar: HTMLElement;
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
  /** the tab shown in this pane changed (or its blocks did): search again for the same text */
  refreshSoon: () => void;
  /** the pane now shows another tab: search it (without moving anything) */
  tabChanged: () => void;
  /** blocks went away or were replaced: search again at once, so the label and the arrows never refer to blocks that are gone */
  refreshNow: () => void;
};

export const attachPaneSearch = (d: SearchDeps): PaneSearch => {
  const bar = document.createElement('div');
  bar.className = 'psearch';
  bar.style.display = 'none';
  bar.setAttribute('role', 'search');
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'sq';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = 'Find in blocks…';
  input.setAttribute('aria-label', 'Find in the output of the blocks of this tab');
  const mk = (cls: string, text: string, title: string) => { const b = document.createElement('button'); b.type = 'button'; b.className = `fb ${cls}`; b.textContent = text; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('mousedown', (e) => e.preventDefault()); return b; };
  const cs = mk('cs', 'Aa', 'Match case');
  cs.setAttribute('aria-pressed', 'false');
  const older = mk('up', '↑', 'Older match (Enter)');
  const newer = mk('down', '↓', 'Newer match (Shift+Enter)');
  const count = document.createElement('span');
  count.className = 'fcount';
  count.setAttribute('role', 'status');
  const x = mk('fx', '×', 'Close the search (Esc)');
  bar.append(input, cs, older, newer, count, x);
  d.after.after(bar);

  let result: SearchResult | null = null;
  let cur = -1;
  let cased = false;
  let typeTimer: ReturnType<typeof setTimeout> | undefined;
  let freshTimer: ReturnType<typeof setTimeout> | undefined;
  let open = false;

  const label = () => {
    count.textContent = !result || input.value === '' ? '' : hitsLabel(cur, result);
    older.disabled = newer.disabled = !result || result.hits.length === 0;
  };
  const run = (go: boolean) => {
    if (!open) return;
    const q = input.value;
    if (q === '') { result = null; cur = -1; d.show(null); d.goto(null); label(); return; }
    const before = result && cur >= 0 ? result.hits[cur] : undefined;
    result = searchBlocks(d.blocks(), { text: q, cs: cased });
    cur = go ? startIndex(result.hits) : keepIndex(before, result.hits);
    d.show(result);
    label();
    if (go) d.goto(cur >= 0 ? result.hits[cur]! : null);
  };
  const step = (dir: 1 | -1) => {
    if (!result || !result.hits.length) return;
    cur = stepIndex(cur, result.hits.length, dir);
    label();
    d.goto(result.hits[cur]!);
  };

  input.addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(() => { typeTimer = undefined; run(true); }, 150); });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); } else if (e.key === 'Enter') {
      e.preventDefault();
      if (typeTimer !== undefined) { clearTimeout(typeTimer); typeTimer = undefined; run(true); } else step(e.shiftKey ? 1 : -1);
    }
  });
  cs.addEventListener('click', () => { cased = !cased; cs.setAttribute('aria-pressed', String(cased)); cs.classList.toggle('on', cased); run(true); });
  older.addEventListener('click', () => step(-1));
  newer.addEventListener('click', () => step(1));
  x.addEventListener('click', () => api.close());

  const api: PaneSearch = {
    bar,
    open: () => { open = true; bar.style.display = ''; d.onToggle?.(); input.focus(); input.select(); if (input.value !== '') run(true); },
    close: () => {
      clearTimeout(typeTimer); clearTimeout(freshTimer);
      typeTimer = freshTimer = undefined;
      open = false;
      bar.style.display = 'none';
      result = null; cur = -1;
      d.show(null);
      d.goto(null);
      d.onToggle?.();
    },
    isOpen: () => open,
    refreshSoon: () => { if (!open || input.value === '') return; clearTimeout(freshTimer); freshTimer = setTimeout(() => { freshTimer = undefined; run(false); }, 400); },
    tabChanged: () => { if (open && input.value !== '') run(false); },
    refreshNow: () => { if (!open) return; clearTimeout(freshTimer); freshTimer = undefined; run(false); },
  };
  return api;
};
