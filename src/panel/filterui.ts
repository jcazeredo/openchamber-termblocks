// The filter of ONE block: a small bar at the top of its output ("Filter lines…", Aa for case, ±N for context lines, a count) and the list of
// matching lines that replaces the normal output while a query is typed. The logic is in core/filter.ts (pure, tested); this file is the DOM.
//
//   - It works on the block's stored text (AnsiView), not on the lines drawn: a match outside the 2000-line window is found. The matching lines are
//     drawn with their colors and links (AnsiView.lineHtml); the last 2000 rows are drawn, "show more" raises that to 20 000 and says when even that
//     is not all (the OLDEST matches are the ones left out, because the end of an output is what a running block is about).
//   - It is incremental: the scan goes in slices of a few milliseconds spread over timers (setTimeout: requestAnimationFrame does not run in a
//     hidden tab), and a block that is still running is scanned from the first line that changed, never from the start.
//   - A folded block: opening the filter UNFOLDS it (you are about to read lines); folding it again hides the filter with the output, and it is brought
//     up to date when the block is opened again.
//   - Typing in the field never leaves the field: Escape closes the filter, nothing here is a global shortcut.
// Only textContent and attributes with numbers are set from page code; the lines come from lineHtml, which escapes everything it was given.

import type { AnsiView } from '../core/ansi.ts';
import { CONTEXT_CHOICES, cleanQuery, countLabel, createScanner, FILTER_SHOW, FILTER_SHOW_ALL, visibleRows, type Scanner } from '../core/filter.ts';

export type BlockFilterDeps = {
  view: AnsiView;
  /** the block's output box: the filter bar and the filtered lines go in it */
  out: HTMLElement;
  /** the block is folded (its output is not mounted) */
  isCollapsed: () => boolean;
  /** unfold it */
  expand: () => void;
};

export type BlockFilter = {
  bar: HTMLElement;
  /** the list of matching lines (a child of `out`; links are looked up in it by data-r, the line's number) */
  flines: HTMLElement;
  open: () => void;
  close: () => void;
  /** the bar is showing */
  isOpen: () => boolean;
  /** a query is set: the filtered lines are drawn instead of the normal ones */
  isActive: () => boolean;
  /** the block's text changed (new output): follow it */
  onOutput: () => void;
  /** the block's output was mounted again (it was folded): draw it up to date */
  onShown: () => void;
  dispose: () => void;
};

const SLICE_MS = 8;
const RENDER_EVERY_MS = 150;
const TYPE_DEBOUNCE_MS = 150;

export const attachBlockFilter = (d: BlockFilterDeps): BlockFilter => {
  const bar = document.createElement('div');
  bar.className = 'fbar';
  bar.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'fq';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = 'Filter lines…';
  input.setAttribute('aria-label', 'Filter the lines of this block');
  const cs = document.createElement('button');
  cs.type = 'button';
  cs.className = 'fb';
  cs.textContent = 'Aa';
  cs.title = 'Match case';
  cs.setAttribute('aria-pressed', 'false');
  const ctx = document.createElement('button');
  ctx.type = 'button';
  ctx.className = 'fb';
  const count = document.createElement('span');
  count.className = 'fcount';
  count.setAttribute('role', 'status');
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'fb fx';
  x.textContent = '×';
  x.title = 'Close the filter (Esc)';
  x.setAttribute('aria-label', 'Close the filter');
  bar.append(input, cs, ctx, count, x);
  for (const b of [cs, ctx, x]) b.addEventListener('mousedown', (e) => e.preventDefault()); // (a click on a button keeps the focus in the field)

  const flines = document.createElement('div');
  flines.className = 'flines';
  const fmore = document.createElement('div');
  fmore.className = 'fmore';
  fmore.style.display = 'none';
  const rowsEl = document.createElement('div');
  rowsEl.className = 'frows';
  flines.append(fmore, rowsEl);

  let cased = false;
  let ctxIdx = 0;
  let showAll = false;
  let query = '';
  let scanner: Scanner | null = null;
  let sliceTimer: ReturnType<typeof setTimeout> | undefined;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let typeTimer: ReturnType<typeof setTimeout> | undefined;
  let lastRender = 0;
  let scanning = false;
  let disposed = false;

  const paintButtons = () => {
    cs.setAttribute('aria-pressed', String(cased));
    cs.classList.toggle('on', cased);
    const c = CONTEXT_CHOICES[ctxIdx]!;
    ctx.textContent = `±${c}`;
    ctx.title = c === 0 ? 'Show only the matching lines (click to add context lines around them)' : `Showing ${c} lines of context around each match (click to change)`;
    ctx.classList.toggle('on', c > 0);
  };
  paintButtons();

  const lineAt = (i: number) => d.view.lineText(i);

  const render = () => {
    clearTimeout(renderTimer);
    renderTimer = undefined;
    if (disposed || !scanner || d.isCollapsed()) return;
    lastRender = Date.now();
    const total = d.view.lineCount();
    const m = scanner.matches;
    const shown = visibleRows(m, total, CONTEXT_CHOICES[ctxIdx]!, showAll ? FILTER_SHOW_ALL : FILTER_SHOW);
    const atEnd = d.out.scrollHeight - d.out.scrollTop - d.out.clientHeight < 40;
    const frag = document.createDocumentFragment();
    for (const r of shown.rows) {
      const row = document.createElement('div');
      if (r.kind === 'gap') { row.className = 'fl gap'; row.textContent = '⋯'; } else {
        row.className = r.kind === 'ctx' ? 'fl ctx' : 'fl';
        row.dataset.r = String(r.row); // a number: the line the link code looks at
        row.innerHTML = d.view.lineHtml(r.row);
      }
      frag.append(row);
    }
    rowsEl.replaceChildren(frag);
    count.textContent = `${countLabel(m.length, total)}${scanning ? ' · searching…' : ''}`;
    if (shown.hidden > 0) {
      fmore.replaceChildren();
      fmore.append(document.createTextNode(`… ${shown.hidden.toLocaleString('en-US')} earlier matching lines not shown`));
      if (!showAll && m.length > FILTER_SHOW) {
        fmore.append(document.createTextNode(' · '));
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = `show up to ${FILTER_SHOW_ALL.toLocaleString('en-US')}`;
        fmore.append(b);
      }
      fmore.style.display = '';
    } else fmore.style.display = 'none';
    if (m.length === 0 && !scanning) { rowsEl.textContent = ''; const none = document.createElement('div'); none.className = 'fnone'; none.textContent = 'No line matches.'; rowsEl.append(none); }
    if (atEnd) d.out.scrollTop = d.out.scrollHeight;
  };
  const renderSoon = () => {
    if (renderTimer !== undefined) return;
    renderTimer = setTimeout(render, Math.max(0, RENDER_EVERY_MS - (Date.now() - lastRender)));
  };

  const step = () => {
    sliceTimer = undefined;
    if (disposed || !scanner || d.isCollapsed()) return;
    scanning = !scanner.run(d.view.lineCount(), lineAt, SLICE_MS);
    if (scanning) { sliceTimer = setTimeout(step, 0); renderSoon(); } else render();
  };
  const kick = () => { if (sliceTimer === undefined) sliceTimer = setTimeout(step, 0); };

  const activate = (q: string) => {
    query = q;
    showAll = false;
    scanner = createScanner({ text: q, cs: cased });
    d.view.touchedFrom = Number.POSITIVE_INFINITY; // from here on the scanner follows the changes
    d.out.classList.add('filtering');
    rowsEl.replaceChildren();
    clearTimeout(sliceTimer);
    sliceTimer = undefined;
    scanning = true;
    kick();
  };
  const deactivate = () => {
    query = '';
    scanner = null;
    scanning = false;
    clearTimeout(sliceTimer); sliceTimer = undefined;
    clearTimeout(renderTimer); renderTimer = undefined;
    d.out.classList.remove('filtering');
    rowsEl.replaceChildren();
    fmore.style.display = 'none';
    count.textContent = '';
  };
  const apply = () => {
    const q = cleanQuery(input.value);
    if (q === '') { deactivate(); return; }
    activate(q);
  };

  input.addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(apply, TYPE_DEBOUNCE_MS); });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); }
    else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(typeTimer); apply(); }
  });
  cs.addEventListener('click', () => { cased = !cased; paintButtons(); if (query !== '') apply(); });
  ctx.addEventListener('click', () => { ctxIdx = (ctxIdx + 1) % CONTEXT_CHOICES.length; paintButtons(); if (scanner) render(); });
  x.addEventListener('click', () => api.close());
  fmore.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) { showAll = true; render(); } });

  const api: BlockFilter = {
    bar, flines,
    open: () => {
      if (d.isCollapsed()) d.expand();
      bar.style.display = '';
      input.focus();
      input.select();
    },
    close: () => {
      clearTimeout(typeTimer);
      input.value = '';
      deactivate();
      bar.style.display = 'none';
    },
    isOpen: () => bar.style.display !== 'none',
    isActive: () => scanner !== null,
    onOutput: () => {
      if (!scanner || d.isCollapsed()) return;
      scanner.rewind(Math.min(d.view.touchedFrom, scanner.scanned));
      d.view.touchedFrom = Number.POSITIVE_INFINITY;
      kick();
    },
    onShown: () => { if (scanner) { scanner.rewind(Math.min(d.view.touchedFrom, scanner.scanned)); d.view.touchedFrom = Number.POSITIVE_INFINITY; kick(); render(); } },
    dispose: () => { disposed = true; clearTimeout(sliceTimer); clearTimeout(renderTimer); clearTimeout(typeTimer); },
  };
  return api;
};
