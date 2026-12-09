// The palette of saved commands and the small form to save or edit one, one set per pane. A popup above the editor, opened by a button of
// the bar (or "Save this command…" in a block's actions): there is NO keyboard shortcut for it (⌘P is the app's command palette). Inside the popup the
// keys are the ordinary ones of a list in a field: ↑ ↓ move, Enter chooses, Esc closes; none of them is global.
//
// Choosing a command only hands it to `choose` (the panel puts it in the editor, with its parameters in view); nothing is run here, and the service never
// runs a saved command either. Every piece of text from the list (names, commands) is put in with textContent; nothing is built from HTML.
// Its own state (query, selection, form) belongs to the pane; the list of commands itself is shared (it is the service's).

import { createSearcher } from '../core/fuzzy.ts';
import { checkInput, COMMAND_MAX, moreLabel, NAME_MAX, normalizeNewlines, PALETTE_MAX, previewCommand, secretHints, type SavedCommand } from '../core/saved.ts';
import type { SavedState } from './savedclient.ts';
import { extractParams, MAX_PARAMS, templateIssues } from '../core/params.ts';

export type SavedUiDeps = {
  pane: HTMLElement;
  composer: HTMLElement;
  ta: HTMLTextAreaElement;
  paneIndex: number;
  state: () => SavedState;
  /** ask the service for the list again (the palette opens with what it has and updates itself when this resolves) */
  reload: () => Promise<void>;
  save: (id: string | undefined, name: string, command: string) => Promise<{ ok: boolean; error?: string; persisted?: boolean }>;
  del: (id: string) => Promise<boolean>;
  /** a command was chosen: put it in the editor (never run it) */
  choose: (c: SavedCommand) => void;
  /** the popup opened or closed (the other popups of the editor close, the ghost hides) */
  onToggle: (open: boolean) => void;
};

export type SavedUi = {
  openList: () => void;
  /** the form with these values (an `id` edits that command; without one it makes a new one) */
  openForm: (init: { id?: string; name: string; command: string }) => void;
  close: () => void;
  isOpen: () => boolean;
  /** the shared list changed (or a reload finished): redraw if open */
  refresh: () => void;
};

export const attachSavedUi = (d: SavedUiDeps): SavedUi => {
  const root = document.createElement('div');
  root.className = 'sp';
  root.style.display = 'none';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Saved commands');
  d.pane.append(root);

  let open = false;
  let mode: 'list' | 'form' = 'list';
  let query = '';
  let sel = 0;
  let shown: SavedCommand[] = [];
  let hidden = 0; // matches beyond what the palette draws
  let confirmId: string | null = null; // a delete waiting for its "Yes"
  let form: { id?: string; name: string; command: string; from: 'list' | 'direct'; error: string; busy: boolean } | null = null;
  let searchKey = '';
  let searcher: ReturnType<typeof createSearcher> | null = null;
  const id = (s: string) => `sp-${d.paneIndex}-${s}`;

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (label: string, cls: string, onClick: () => void, title?: string) => {
    const b = el('button', cls, label);
    b.type = 'button';
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    b.addEventListener('mousedown', (e) => e.preventDefault()); // (inside a field the focus stays; a click still works)
    b.addEventListener('click', onClick);
    return b;
  };
  const place = () => { root.style.bottom = `${d.composer.offsetHeight + 4}px`; };

  const close = () => {
    if (!open) return;
    open = false;
    form = null;
    confirmId = null;
    root.style.display = 'none';
    root.replaceChildren();
    d.onToggle(false);
  };
  const closeAndFocus = () => { close(); d.ta.focus(); };

  // ---- the list ----------------------------------------------------------------------------------------------------------------------

  const compute = () => {
    const cmds = d.state().commands;
    const key = cmds.map((c) => `${c.id}\u0000${c.name}\u0000${c.updatedAt}`).join('\u0001');
    if (key !== searchKey || !searcher) {
      searchKey = key;
      searcher = createSearcher(cmds.map((c) => `${c.name}  ${c.command.split('\n')[0]!.slice(0, 120)}`));
    }
    const all = searcher.search(query, cmds.length || 1); // (at most 200 saved commands: cheap)
    const r = all.slice(0, PALETTE_MAX);
    shown = r.map((x) => cmds[x.index]!);
    hidden = all.length - r.length;
    return r;
  };

  const markName = (parent: HTMLElement, name: string, positions: readonly number[]) => {
    const on = new Set(positions.filter((p) => p < name.length));
    if (!on.size) { parent.textContent = name; return; }
    let run = '';
    let hot = false;
    const flush = () => { if (!run) return; if (hot) { const m = document.createElement('mark'); m.textContent = run; parent.append(m); } else parent.append(document.createTextNode(run)); run = ''; };
    for (let i = 0; i < name.length; i++) { const h = on.has(i); if (h !== hot) { flush(); hot = h; } run += name[i]; }
    flush();
  };

  const renderList = () => {
    root.replaceChildren();
    const st = d.state();
    const head = el('div', 'sp-head');
    const input = el('input', 'sp-q');
    input.type = 'text';
    input.placeholder = 'Search saved commands…';
    input.value = query;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Search saved commands');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', id('list'));
    input.setAttribute('aria-autocomplete', 'list');
    head.append(input, button('New', 'sp-btn', () => openForm({ name: '', command: '' }, 'list'), 'Save a new command'), button('×', 'sp-btn sp-x', closeAndFocus, 'Close (Esc)'));
    const list = el('ul', 'sp-list');
    list.id = id('list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Saved commands');
    const results = compute();
    if (sel >= shown.length) sel = Math.max(0, shown.length - 1);
    shown.forEach((c, i) => {
      const li = el('li');
      li.id = id(`o${i}`);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === sel));
      if (i === sel) li.classList.add('on');
      if (confirmId === c.id) {
        li.classList.add('asking');
        li.append(el('span', 'sp-ask', `Delete “${c.name.length > 40 ? `${c.name.slice(0, 39)}…` : c.name}”?`));
        li.append(button('Delete', 'sp-btn sp-danger', () => { confirmId = null; void d.del(c.id).then((ok) => { if (!ok) toastIn('Could not delete'); }); }), button('Keep', 'sp-btn', () => { confirmId = null; renderList(); input.focus(); }));
        list.append(li);
        return;
      }
      const main = el('div', 'sp-main');
      const name = el('span', 'sp-name');
      markName(name, c.name, results[i]?.positions ?? []);
      const params = extractParams(c.command);
      main.append(name);
      for (const p of params.slice(0, 6)) main.append(el('span', 'sp-param', p.def !== null ? `${p.name}=${p.def.length > 12 ? `${p.def.slice(0, 11)}…` : p.def}` : p.name));
      if (params.length > 6) main.append(el('span', 'sp-param', `+${params.length - 6}`));
      const cmd = el('div', 'sp-cmd', previewCommand(c.command, 160));
      const acts = el('span', 'sp-acts');
      acts.append(
        button('Edit', 'sp-btn', () => openForm({ id: c.id, name: c.name, command: c.command }, 'list'), `Edit “${c.name}”`),
        button('Delete', 'sp-btn', () => { confirmId = c.id; renderList(); }, `Delete “${c.name}”`),
      );
      li.append(main, acts, cmd);
      li.addEventListener('mousedown', (e) => { if (!(e.target as HTMLElement).closest('button')) e.preventDefault(); });
      li.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button')) choose(i); });
      li.addEventListener('mousemove', () => { if (sel !== i) { sel = i; paintSel(); } });
      list.append(li);
    });
    const more = moreLabel(shown.length + hidden, shown.length);
    if (more) { const li = el('li', 'sp-more', more); li.setAttribute('role', 'presentation'); list.append(li); }
    if (!shown.length) {
      const msg = !st.loaded ? 'Loading…' : st.error ? st.error : st.commands.length ? 'No saved command matches.' : 'Nothing saved yet. Use “New”, or the bookmark button of a block, to save a command. Parts like {{name}} or {{name=default}} become parameters.';
      list.append(el('li', 'sp-empty', msg));
    }
    const foot = el('div', 'sp-foot');
    foot.append(el('span', '', '↑ ↓ choose · Enter puts it in the editor (does not run it) · Esc closes'));
    if (st.loaded && !st.persistent) foot.append(el('span', 'sp-warn', 'Not kept: the service has no data folder, so these are lost when it stops.'));
    if (st.bad > 0) foot.append(el('span', 'sp-warn', 'A damaged saved-commands file was set aside (saved.json.bad); the rest was kept.'));
    root.append(head, list, foot);
    input.addEventListener('input', () => { query = input.value; sel = 0; confirmId = null; renderList(); const q = root.querySelector('.sp-q') as HTMLInputElement; q.focus(); q.setSelectionRange(q.value.length, q.value.length); });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); if (shown.length) { sel = (sel + 1) % shown.length; paintSel(); } return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { sel = (sel - 1 + shown.length) % shown.length; paintSel(); } return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (confirmId === null) choose(sel); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (confirmId !== null) { confirmId = null; renderList(); (root.querySelector('.sp-q') as HTMLInputElement).focus(); } else closeAndFocus(); }
    });
    place();
    paintSel();
  };

  const paintSel = () => {
    const list = root.querySelector('.sp-list');
    const input = root.querySelector('.sp-q');
    if (!list || !input) return;
    for (let i = 0; i < list.children.length; i++) {
      const li = list.children[i] as HTMLElement;
      if (li.getAttribute('role') !== 'option') continue;
      li.setAttribute('aria-selected', String(i === sel));
      li.classList.toggle('on', i === sel);
    }
    (list.children[sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
    if (shown.length) input.setAttribute('aria-activedescendant', id(`o${sel}`)); else input.removeAttribute('aria-activedescendant');
  };

  const choose = (i: number) => {
    const c = shown[i];
    if (!c) return;
    closeAndFocus();
    d.choose(c);
  };

  // ---- the form ----------------------------------------------------------------------------------------------------------------------

  const toastIn = (text: string) => { const n = root.querySelector('.sp-foot'); if (n) n.append(el('span', 'sp-warn', text)); };

  const renderForm = () => {
    const f = form;
    if (!f) return;
    root.replaceChildren();
    const title = el('div', 'sp-title', f.id ? 'Edit saved command' : 'Save a command');
    const nameIn = el('input', 'sp-in');
    nameIn.type = 'text';
    nameIn.maxLength = NAME_MAX + 20;
    nameIn.value = f.name;
    nameIn.placeholder = 'Name (e.g. “Deploy to staging”)';
    nameIn.setAttribute('aria-label', 'Name');
    nameIn.spellcheck = false;
    const cmdIn = el('textarea', 'sp-ta');
    cmdIn.rows = Math.min(6, Math.max(2, f.command.split('\n').length));
    cmdIn.value = f.command;
    cmdIn.placeholder = 'Command. Write {{name}} or {{name=default}} where a value goes; \\{{ is a literal {{';
    cmdIn.spellcheck = false;
    cmdIn.setAttribute('aria-label', 'Command');
    cmdIn.setAttribute('autocapitalize', 'off');
    const info = el('div', 'sp-info');
    const warn = el('div', 'sp-warn sp-secret');
    const err = el('div', 'sp-err');
    err.setAttribute('role', 'alert');
    const note = el('div', 'sp-note', 'Kept as plain text on this computer (a file in the service’s data folder, readable only by you), never sent anywhere. Do not put passwords, tokens or keys in it: use a {{parameter}} for them. A saved command is never run by itself: choosing it only puts it in the editor.');
    const save = button(f.id ? 'Save changes' : 'Save', 'sp-btn sp-primary', () => void submit());
    const cancel = button('Cancel', 'sp-btn', () => { if (f.from === 'list') { form = null; mode = 'list'; renderList(); (root.querySelector('.sp-q') as HTMLInputElement).focus(); } else closeAndFocus(); });
    const row = el('div', 'sp-row');
    row.append(save, cancel);
    root.append(title, nameIn, cmdIn, info, warn, err, note, row);

    const check = () => {
      f.name = nameIn.value;
      f.command = normalizeNewlines(cmdIn.value); // (a textarea already gives LF; the service refuses CR)
      const c = checkInput(f.name, f.command);
      const params = c.ok ? extractParams(c.command) : [];
      const issues = c.ok ? templateIssues(c.command) : [];
      const bits: string[] = [];
      if (c.ok) {
        bits.push(params.length ? `Parameters: ${params.map((p) => (p.def !== null ? `${p.name} (default “${p.def}”)` : p.name)).join(', ')}` : 'No parameters.');
        for (const i of issues) {
          if (i.kind === 'too-many') bits.push(`Too many parameters (${i.count}; at most ${MAX_PARAMS}).`);
          else if (i.kind === 'conflicting-defaults') bits.push(`“${i.name}” has two different defaults; the first is used.`);
          else bits.push(`${i.text} is not a parameter and stays as written (write \\{{ to be explicit).`);
        }
      }
      info.textContent = bits.join(' ');
      const hints = c.ok ? secretHints(c.command) : [];
      warn.textContent = hints.length ? `This looks like it holds ${hints.join('; ')}. It would be stored as plain text: use a {{parameter}} instead.` : '';
      warn.style.display = hints.length ? '' : 'none';
      const tooMany = issues.some((i) => i.kind === 'too-many');
      const msg = !c.ok ? c.error : tooMany ? 'Too many parameters.' : '';
      err.textContent = f.error || (f.name || f.command ? msg : '');
      save.disabled = !c.ok || tooMany || f.busy;
      if (f.command.length > COMMAND_MAX - 200 && c.ok) info.textContent += ` (${f.command.length}/${COMMAND_MAX} characters)`;
    };
    const submit = async () => {
      check();
      const c = checkInput(f.name, f.command);
      if (!c.ok || save.disabled) return;
      f.busy = true; f.error = ''; save.disabled = true; save.textContent = 'Saving…';
      const r = await d.save(f.id, c.name, c.command);
      if (!open || form !== f) return; // closed meanwhile
      f.busy = false;
      if (!r.ok) { f.error = r.error ?? 'Could not save'; save.textContent = f.id ? 'Save changes' : 'Save'; check(); return; }
      query = '';
      sel = 0;
      form = null;
      if (f.from === 'direct') closeAndFocus(); else { mode = 'list'; renderList(); (root.querySelector('.sp-q') as HTMLInputElement).focus(); }
    };
    for (const x of [nameIn, cmdIn]) x.addEventListener('input', () => { f.error = ''; check(); });
    nameIn.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); cmdIn.focus(); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel.click(); }
    });
    cmdIn.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); return; } // (a key inside the field; plain Enter is a line break)
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel.click(); }
    });
    check();
    place();
    (f.name ? cmdIn : nameIn).focus();
  };

  const openForm = (init: { id?: string; name: string; command: string }, from: 'list' | 'direct') => {
    const was = open;
    open = true;
    mode = 'form';
    form = { ...init, command: normalizeNewlines(init.command), from, error: '', busy: false };
    root.style.display = '';
    renderForm();
    if (!was) d.onToggle(true);
  };

  // A click anywhere outside the popup (the editor, a block, the bar) closes it; so does the focus leaving the popup.
  document.addEventListener('mousedown', (e) => {
    if (open && !root.contains(e.target as Node) && !(e.target as HTMLElement | null)?.closest?.('[data-saved-open]')) close();
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { e.preventDefault(); closeAndFocus(); } });

  const refresh = () => {
    if (!open || mode !== 'list' || confirmId) return;
    const i = root.querySelector('.sp-q') as HTMLInputElement | null;
    const had = !!i && document.activeElement === i;
    if (i) query = i.value;
    renderList();
    if (had) { const n = root.querySelector('.sp-q') as HTMLInputElement; n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
  };

  return {
    openList: () => {
      if (open && mode === 'list') { closeAndFocus(); return; }
      const was = open;
      open = true;
      mode = 'list';
      form = null;
      query = '';
      sel = 0;
      confirmId = null;
      root.style.display = '';
      renderList();
      if (!was) d.onToggle(true);
      (root.querySelector('.sp-q') as HTMLInputElement).focus();
      void d.reload().then(refresh);
    },
    openForm: (init) => openForm(init, 'direct'),
    close,
    isOpen: () => open,
    refresh,
  };
};
