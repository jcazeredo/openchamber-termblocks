// Tab completion in the editor, one set per pane: asks the service what could complete the word under the caret and shows it.
// The logic that decides what a candidate looks like and how it is written into the line is in core/complete.ts (pure, tested);
// the service does the listing (service/complete.ts). This file is only the keys, the request and the small menu above the editor.
//
// Rules (they are what the README promises):
//   - Tab with nothing else to do asks for completions. A visible ghost suggestion has priority (the caller asks it first);
//     while a command runs the editor text is the program's input, so Tab does nothing; a selection is not completed.
//   - One candidate: written at once (a folder ends with "/", anything else with a space). Several: the common start is written (if it
//     goes further than what is typed) and the menu opens, with the first one selected.
//   - In the menu: ↑ ↓ (and Shift-Tab for up) move, Enter or Tab accept the selected one, Esc closes without touching the line, and
//     any other key (typing, caret moves) closes it and goes on its way.
//   - Nothing to complete = nothing happens (the focus stays in the editor; a Tab character is never inserted).
//   - The editor never waits: the request has its own time limit, and an answer that arrives after the line or the caret changed (or
//     after a newer Tab) is dropped.
// Names of files and commands only live in the menu while it is open: they are not logged, saved or sent anywhere else.

import { applyItem, MAX_LINE, type CompleteResult, type Item, type Quote } from '../core/complete.ts';

export type CompletionDeps = {
  ta: HTMLTextAreaElement;
  pane: HTMLElement;
  composer: HTMLElement;
  paneIndex: number;
  /** the session this pane shows (completion always uses it), or null */
  sessionId: () => string | null;
  /** a command is running in that session: what is typed goes to the program */
  isBusy: () => boolean;
  /** another popup of the editor (Ctrl-R) is open */
  blocked: () => boolean;
  /** asks the service; resolves to null on any failure or timeout */
  request: (sessionId: string, line: string, cursor: number) => Promise<CompleteResult | null>;
  /** the line was changed by us */
  onReplaced: () => void;
  /** the menu opened or closed (the ghost suggestion hides while it is open) */
  onToggle: () => void;
};

export type CompletionUi = {
  /** True when the key was used. */
  handleKeydown: (e: KeyboardEvent) => boolean;
  close: () => void;
  isOpen: () => boolean;
};

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);
export const KIND_LABEL: Record<Item['kind'], string> = { dir: 'dir', file: 'file', cmd: 'cmd', alias: 'alias', builtin: 'builtin', func: 'func' };

/** How much of a candidate's name is what was typed (to bold it): the last path segment typed, without quotes and backslashes. */
export const typedLength = (typedRaw: string, name: string): number => {
  const seg = typedRaw.slice(typedRaw.lastIndexOf('/') + 1).replace(/\\(.)/g, '$1').replace(/['"]/g, '');
  return name.startsWith(seg) ? seg.length : 0;
};

export const attachCompletionUi = (d: CompletionDeps): CompletionUi => {
  const { ta } = d;
  const menu = document.createElement('div');
  menu.className = 'cm';
  menu.style.display = 'none';
  const listId = `cm-list-${d.paneIndex}`;
  const list = document.createElement('ul');
  list.className = 'cm-list';
  list.id = listId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Completions');
  menu.append(list);
  d.pane.append(menu);
  ta.setAttribute('aria-autocomplete', 'list');
  ta.setAttribute('aria-haspopup', 'listbox');

  let open = false;
  let items: Item[] = [];
  let closing: Quote = '';
  let from = 0;
  let to = 0;
  let typedRaw = '';
  let sel = 0;
  let seq = 0; // a newer Tab, or any change, makes older answers worthless

  const optId = (i: number) => `cm-${d.paneIndex}-${i}`;
  const paint = () => {
    for (let i = 0; i < list.children.length; i++) {
      const li = list.children[i] as HTMLElement;
      li.setAttribute('aria-selected', String(i === sel));
      li.classList.toggle('on', i === sel);
    }
    (list.children[sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
    ta.setAttribute('aria-activedescendant', optId(sel));
  };
  const close = () => {
    seq++;
    if (!open) return;
    open = false;
    items = [];
    menu.style.display = 'none';
    list.replaceChildren();
    ta.setAttribute('aria-expanded', 'false');
    ta.removeAttribute('aria-controls');
    ta.removeAttribute('aria-activedescendant');
    d.onToggle();
  };
  const apply = (item: Item, f: number, t: number, q: Quote) => {
    const r = applyItem(ta.value, f, t, item, q);
    ta.value = r.line;
    ta.setSelectionRange(r.caret, r.caret);
    d.onReplaced();
  };
  const accept = (i: number) => {
    const item = items[i];
    if (!item) return;
    const f = from;
    const t = to;
    const q = closing;
    close();
    apply(item, f, t, q);
    ta.focus();
  };
  const show = () => {
    list.replaceChildren();
    items.forEach((it, i) => {
      const li = document.createElement('li');
      li.id = optId(i);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      const name = it.display ?? it.text;
      const n = typedLength(typedRaw, name);
      const label = document.createElement('span');
      label.className = 'cm-name';
      if (n > 0) { const m = document.createElement('mark'); m.textContent = name.slice(0, n); label.append(m, document.createTextNode(name.slice(n))); } else label.textContent = name;
      const kind = document.createElement('span');
      kind.className = `cm-kind k-${it.kind}`;
      kind.textContent = KIND_LABEL[it.kind];
      li.append(label, kind);
      li.addEventListener('mousedown', (e) => e.preventDefault()); // keep the focus in the editor
      li.addEventListener('click', () => accept(i));
      li.addEventListener('mousemove', () => { if (sel !== i) { sel = i; paint(); } });
      list.append(li);
    });
    sel = 0;
    menu.style.bottom = `${d.composer.offsetHeight + 4}px`;
    menu.style.display = '';
    const was = open;
    open = true;
    ta.setAttribute('aria-expanded', 'true');
    ta.setAttribute('aria-controls', listId);
    paint();
    if (!was) d.onToggle();
  };

  const complete = async () => {
    const sid = d.sessionId();
    const line = ta.value;
    const caret = ta.selectionStart ?? line.length;
    if (!sid || line.length > MAX_LINE) return;
    const mine = ++seq;
    const r = await d.request(sid, line, caret);
    // Late: another Tab, a key, a different line or caret, another session, or a command started meanwhile.
    if (mine !== seq || !r || ta.value !== line || (ta.selectionStart ?? -1) !== caret || sid !== d.sessionId() || d.isBusy()) return;
    if (!r.items.length) return;
    const first = r.items[0]!;
    if (r.items.length === 1) { apply(first, r.replaceFrom, r.replaceTo, r.closing); return; }
    let end = r.replaceTo;
    if (r.common.length > r.replaceTo - r.replaceFrom) { // the common start goes further than what is typed: write it
      ta.value = line.slice(0, r.replaceFrom) + r.common + line.slice(r.replaceTo);
      const c = r.replaceFrom + r.common.length;
      ta.setSelectionRange(c, c);
      d.onReplaced();
      end = c;
    }
    items = r.items;
    closing = r.closing;
    from = r.replaceFrom;
    to = end;
    typedRaw = ta.value.slice(from, to);
    show();
  };

  ta.addEventListener('input', close);
  ta.addEventListener('blur', close);
  ta.addEventListener('mousedown', close);
  ta.addEventListener('compositionstart', close);

  return {
    handleKeydown: (e) => {
      if (e.isComposing) return false;
      if (MODIFIER_KEYS.has(e.key)) return false;
      const k = e.key;
      if (open) {
        const move = (n: number) => { sel = (sel + n + items.length) % items.length; paint(); };
        if (k === 'ArrowDown' && !e.shiftKey && !e.metaKey && !e.altKey) { e.preventDefault(); move(1); return true; }
        if (k === 'ArrowUp' && !e.shiftKey && !e.metaKey && !e.altKey) { e.preventDefault(); move(-1); return true; }
        if (k === 'Tab' && e.shiftKey) { e.preventDefault(); move(-1); return true; }
        if (k === 'Tab' || (k === 'Enter' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); accept(sel); return true; }
        if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return true; }
        close(); // any other key: the menu is no longer about what is in the editor
        return false;
      }
      if (k !== 'Tab' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) { if (k !== 'Tab') seq++; return false; } // typing drops a request in flight
      // Tab, no menu. Not when a program is reading what is typed, another popup is open, or text is selected.
      if (d.isBusy() || d.blocked() || ta.selectionStart !== ta.selectionEnd) return false;
      e.preventDefault(); // never a Tab character, never the focus leaving
      void complete();
      return true;
    },
    close,
    isOpen: () => open,
  };
};
