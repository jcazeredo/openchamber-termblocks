// Stand-in for @openchamber/sdk in the local preview: same calls the panel uses,
// served by the preview server (which proxies to the real built service).

const tokens = {
  background: '#16161e', elevated: '#1f2030', foreground: '#c0caf5', muted: '#7f87a8', subtle: '#2a2b3d', border: '#2e3048',
  hover: '#2a2c44', selection: '#3a4170', focus: '#7aa2f7', primary: '#7aa2f7', mutedSurface: '#242538', elevatedForeground: '#c0caf5',
  active: '#34365a', selectionForeground: '#ffffff', primaryForeground: '#10131f', primaryText: '#8db0ff', successText: '#9ece6a',
  warningText: '#e0af68', errorText: '#f7768e', infoText: '#7dcfff', success: '#9ece6a', warning: '#e0af68', error: '#f7768e', info: '#7dcfff',
  font: 'ui-sans-serif, system-ui, -apple-system, sans-serif', mono: 'ui-monospace, SFMono-Regular, Menlo, monospace', radius: '8px', fontSize: '0.875rem',
};

// ?theme=light: a light palette (the same token names), to look at the popups and menus in both themes.
const lightTokens = {
  ...tokens,
  background: '#fafafa', elevated: '#ffffff', foreground: '#24292f', muted: '#6e7781', subtle: '#eef0f3', border: '#d0d7de',
  hover: '#eaeef2', selection: '#cfe3ff', focus: '#0969da', primary: '#0969da', mutedSurface: '#f3f4f6', elevatedForeground: '#24292f',
  active: '#dbe6f5', selectionForeground: '#000000', primaryForeground: '#ffffff', primaryText: '#0550ae', successText: '#1a7f37',
  warningText: '#9a6700', errorText: '#cf222e', infoText: '#0969da', success: '#1a7f37', warning: '#9a6700', error: '#cf222e', info: '#0969da',
};
const light = new URLSearchParams(location.search).get('theme') === 'light';

// The host's toast and rail badge, simulated and made visible (the real ones belong to OpenChamber). A small box bottom-right shows the
// badge count and every toast; "simulate: panel not in view" makes the panel believe it is hidden/unfocused, so a command that ends
// then raises a toast + badge, and switching it off ("looking at the panel") clears the badge, as the host does when the panel opens.
//   ?modClick=1        a click on a path counts as ⌘+click (see below)
//   ?width=N           (see "layout check" below: with it the check measures that width only, as loaded)
//   ?hidden            starts with the panel "not in view"            ?notifyAfter=1   the limit (seconds) when none was saved
const params = new URLSearchParams(location.search);
let simHidden = params.has('hidden');
const realHasFocus = document.hasFocus.bind(document);
document.hasFocus = () => (simHidden ? false : realHasFocus() || params.has('assumeFocus'));
const mountHostBox = () => {
  const box = document.createElement('div');
  box.id = 'mock-host';
  box.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99999;width:300px;font:12px ui-monospace,Menlo,monospace;color:#c0caf5;background:rgba(20,20,30,.92);border:1px solid #555;border-radius:8px;padding:6px 8px;pointer-events:none';
  box.innerHTML = '<div style="display:flex;gap:8px;align-items:center"><b>host (simulated)</b><span id="mh-badge" style="margin-left:auto;background:#444;border-radius:9px;padding:0 7px">badge: none</span></div><div id="mh-toasts"></div><button id="mh-hide" style="pointer-events:auto;margin-top:4px;font:inherit"></button> <button id="mh-layout" style="pointer-events:auto;margin-top:4px;font:inherit">layout check</button><div id="mh-layout-out" style="white-space:pre-wrap;overflow-wrap:anywhere"></div>';
  document.body.append(box);
  const btn = box.querySelector('#mh-hide') as HTMLButtonElement;
  const label = () => { btn.textContent = simHidden ? 'simulate: panel NOT in view (click = look at it)' : 'simulate: panel in view (click = look away)'; };
  label();
  (box.querySelector('#mh-layout') as HTMLButtonElement).addEventListener('click', async () => {
    const out = box.querySelector('#mh-layout-out') as HTMLElement;
    out.textContent = 'measuring…';
    const r = await layoutCheck();
    const summary = `${r.failures.length === 0 ? 'LAYOUT OK' : `LAYOUT FAIL (${r.failures.length})`}: ${r.checked} header checks (${r.panes} pane${r.panes === 1 ? '' : 's'}) at panel ${r.widths.join('/')} px and pane ${r.paneWidths.join('/')} px (rest, selected, focus); narrowest command ${JSON.stringify(r.minCmd)}`;
    out.textContent = `${summary}${r.failures.slice(0, 6).map((f) => `\n- ${f}`).join('')}`;
    logCall('layout', r);
  });
  btn.addEventListener('click', () => { simHidden = !simHidden; label(); if (!simHidden) { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); } });
  return box;
};
// ?width=360: the panel container is limited to that many pixels (the iframe IS the panel, so what matters is the width of the container, not of the window).
// A "layout check" button in the host box (always there) measures every block header at 320/360/390/480/700/900/1290 px, in three states
// (rest, selected = what :hover also does, keyboard focus), and proves with getBoundingClientRect that status, duration, "Explain error", the star, the
// matches count and the actions are inside the header and the pane, overlap nothing, and that nothing scrolls sideways. The result is in the box and in /host-log ('layout').
const fixedWidth = Number(params.get('width'));
if (Number.isFinite(fixedWidth) && fixedWidth >= 200) {
  const st = document.createElement('style');
  st.textContent = `html, body { width: ${Math.floor(fixedWidth)}px !important; max-width: ${Math.floor(fixedWidth)}px; }`;
  document.head.append(st);
}
type Box = { l: number; r: number; t: number; b: number };
const rectOf = (e: Element): Box | null => {
  const r = (e as HTMLElement).getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' ? { l: r.left, r: r.right, t: r.top, b: r.bottom } : null;
};
const WIDTHS = [320, 360, 390, 480, 700, 900, 1290]; // the width of the whole panel (what the owner's window gives it; with a saved split each pane gets half)
const PANE_WIDTHS = [120, 160, 200, 250, 280, 400, 700]; // the width of ONE pane (120 is the divider's minimum): every pane is forced to it
const nextFrame = () => new Promise<void>((res) => setTimeout(res, 20)); // (not requestAnimationFrame: it does not run in a hidden tab; reading a box forces the layout anyway)
export const layoutCheck = async (): Promise<{ widths: number[]; paneWidths: number[]; panes: number; checked: number; failures: string[]; minCmd: Record<string, number>; rows: Record<string, number> }> => {
  const prev = document.body.style.cssText;
  const failures: string[] = [];
  const minCmd: Record<string, number> = {};
  const rows: Record<string, number> = {};
  let checked = 0;
  const blocks = [...document.querySelectorAll<HTMLElement>('.pane .block')];
  const paneEls = [...document.querySelectorAll<HTMLElement>('.pane')];
  const scenarios: { label: string; w: number; pane: number | null }[] = [...(Number.isFinite(fixedWidth) && fixedWidth >= 200 ? [Math.floor(fixedWidth)] : WIDTHS).map((w) => ({ label: `${w}px`, w, pane: null })), ...PANE_WIDTHS.map((p) => ({ label: `pane ${p}px`, w: 2000, pane: p }))];
  for (const sc of scenarios) {
    const w = sc.w;
    document.body.style.cssText = `${prev};width:${w}px;max-width:${w}px`;
    for (const pe of paneEls) pe.style.cssText = sc.pane === null ? '' : `flex: 0 0 ${sc.pane}px; width: ${sc.pane}px;`;
    for (const state of ['rest', 'selected', 'focus'] as const) {
      for (const b of blocks) { b.classList.remove('selected'); (document.activeElement as HTMLElement | null)?.blur?.(); }
      for (const b of blocks) {
        if (state === 'selected') b.classList.add('selected');
        if (state === 'focus') (b.querySelector('.fold') as HTMLElement | null)?.focus();
        await nextFrame();
        const pane = b.closest('.pane') as HTMLElement;
        const head = b.querySelector('.bhead') as HTMLElement;
        const pr = rectOf(pane)!; const hr = rectOf(head);
        const tag = `${sc.label} ${state} "${(b.querySelector('.cmd')?.textContent ?? '').slice(0, 18)}"${b.classList.contains('collapsed') ? ' [folded]' : ''}${b.classList.contains('pinned') ? ' [pinned]' : ''}${b.classList.contains('fail') ? ' [error]' : ''}`;
        if (!hr || !pr) { failures.push(`${tag}: no header box`); continue; }
        checked++;
        const items: [string, Box][] = [];
        for (const sel of ['.cmd', '.explain', '.hits', '.pinmark', '.cnt', '.meta > span:not([class])', '.pill', '.actions']) {
          const e = b.querySelector(sel);
          const r = e && rectOf(e);
          if (r && (e as HTMLElement).offsetParent !== null) items.push([sel, r]);
        }
        for (const btn of b.querySelectorAll<HTMLElement>('.actions > button')) { const r = rectOf(btn); if (r && btn.offsetParent !== null) items.push(['.actions button', r]); } // every button must be reachable
        for (const [sel, r] of items) {
          if (r.l < hr.l - 0.5 || r.r > hr.r + 0.5) failures.push(`${tag}: ${sel} outside the header (${Math.round(r.l)}-${Math.round(r.r)} vs ${Math.round(hr.l)}-${Math.round(hr.r)})`);
          if (r.l < pr.l - 0.5 || r.r > pr.r + 0.5) failures.push(`${tag}: ${sel} outside the pane`);
        }
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
          if (items[i]![0] === '.actions' && items[j]![0] === '.actions button') continue; // (a box and what is inside it)
          const a = items[i]![1]; const c = items[j]![1];
          const ox = Math.min(a.r, c.r) - Math.max(a.l, c.l); const oy = Math.min(a.b, c.b) - Math.max(a.t, c.t);
          if (ox > 1 && oy > 1) failures.push(`${tag}: ${items[i]![0]} overlaps ${items[j]![0]}`);
        }
        const need = ['.pill', '.explain'].filter((s) => { const e = b.querySelector(s) as HTMLElement | null; return e && getComputedStyle(e).display !== 'none'; });
        for (const s of need) if (!items.some(([k]) => k === s)) failures.push(`${tag}: ${s} is not visible`);
        const cmd = items.find(([k]) => k === '.cmd');
        if (cmd) { const cw = cmd[1].r - cmd[1].l; minCmd[sc.label] = Math.min(minCmd[sc.label] ?? 1e9, cw); if (cw < (sc.pane !== null && sc.pane < 200 ? 16 : 40)) failures.push(`${tag}: the command is only ${Math.round(cw)}px wide`); }
        const list = b.closest('.list') as HTMLElement;
        if (list.scrollWidth > list.clientWidth + 1) failures.push(`${tag}: the list scrolls sideways (${list.scrollWidth} > ${list.clientWidth})`);
        if (pane.scrollWidth > pane.clientWidth + 1) { const wide = [...pane.querySelectorAll<HTMLElement>('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > pr.r + 1 && getComputedStyle(e).display !== 'contents'; }).slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`); failures.push(`${tag}: the pane scrolls sideways (${pane.scrollWidth} > ${pane.clientWidth}) because of ${wide.join(', ') || '?'}`); }
        if (head.scrollWidth > head.clientWidth + 1) failures.push(`${tag}: the header overflows (${head.scrollWidth} > ${head.clientWidth})`);
        if (sc.pane === null && document.body.scrollWidth > w + 1) failures.push(`${tag}: the content is wider than the panel (${document.body.scrollWidth} > ${w})`);
        rows[`${sc.label}/${state}`] = Math.max(rows[`${sc.label}/${state}`] ?? 0, Math.round(hr.b - hr.t));
      }
    }
  }
  for (const b of blocks) b.classList.remove('selected');
  for (const pe of paneEls) pe.style.cssText = '';
  document.body.style.cssText = prev;
  return { widths: WIDTHS, paneWidths: PANE_WIDTHS, panes: paneEls.length, checked, failures, minCmd, rows };
};
// ?modClick=1: the browser tool of the preview cannot hold ⌘ while it clicks, so every plain click on a `file:line` path is repeated by this
// page as a ⌘+click (a synthetic click with metaKey), which goes through the panel's own handler. Preview only.
if (params.has('modClick')) {
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement | null;
    if (e.isTrusted && t?.closest?.('.lk.p') && !e.metaKey) {
      e.stopImmediatePropagation();
      t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true }));
    }
  }, true);
}
let hostBox: HTMLElement | null = null;
const box = () => hostBox ?? (document.body ? (hostBox = mountHostBox()) : null);
const logCall = (what: string, payload: unknown) => { void fetch('/host-log', { method: 'POST', body: JSON.stringify({ what, payload, at: Date.now() }) }).catch(() => undefined); };

export const connectHost = () => {
  if (document.body) box(); else document.addEventListener('DOMContentLoaded', () => { box(); });
  const listeners: ((e: { topic: string; data: unknown }) => void)[] = [];
  const noCompose = new URLSearchParams(location.search).get('noCompose');
  const host = {
    onReady: (fn: (c: unknown) => void) => {
      setTimeout(() => fn({ theme: light ? { mode: 'light', tokens: lightTokens } : { mode: 'dark', tokens }, locale: 'en', directory: new URLSearchParams(location.search).get('cwd'), surface: 'panel' }), 0);
      return () => undefined;
    },
    // The preview server owns the "project directory" (POST /dir changes it); the page polls it like the host would push it.
    onDirectory: (fn: (d: string | null) => void) => {
      let last: string | null = new URLSearchParams(location.search).get('cwd');
      const t = setInterval(async () => {
        try { const d = (await (await fetch('/dir')).text()) || null; if (d !== last) { last = d; fn(d); } } catch { /* preview server gone */ }
      }, 400);
      return () => clearInterval(t);
    },
    onServiceEvent: (fn: (e: { topic: string; data: unknown }) => void) => { listeners.push(fn); return () => undefined; },
    serviceRequest: async (req: { method: string; path: string; body?: string }) => {
      const r = await fetch(`/svc${req.path}`, { method: req.method, body: req.body, headers: { 'content-type': 'application/json' } });
      return { status: r.status, body: await r.text() };
    },
    writeClipboard: async (text: string) => { (window as unknown as { __clip: string }).__clip = text; await fetch('/clip', { method: 'POST', body: text }); },
    // Survives a page reload, like the real extension storage (a JSON value per key).
    storage: {
      get: async (key: string) => {
        try {
          const v = localStorage.getItem(`mock:${key}`);
          if (v === null && key === 'notify1' && params.get('notifyAfter')) return { v: 1, afterSec: Number(params.get('notifyAfter')) };
          return v === null ? undefined : JSON.parse(v);
        } catch { return undefined; }
      },
      set: async (key: string, value: unknown) => { try { localStorage.setItem(`mock:${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
      delete: async (key: string) => { try { localStorage.removeItem(`mock:${key}`); } catch { /* private mode */ } },
    },
    setBadge: async (count: number | null) => {
      logCall('badge', { count });
      const b = box()?.querySelector('#mh-badge') as HTMLElement | null;
      if (b) { b.textContent = count === null ? 'badge: none' : `badge: ${count}`; b.style.background = count === null ? '#444' : '#c0392b'; }
    },
    // The host's openUrl: only http(s), 1-2000 characters (it rejects anything else, as the real one does); here it just shows what it was given.
    //   ?openUrlFail=1   the host refuses (the panel then copies the link instead)
    openUrl: async (url: string) => {
      logCall('openUrl', { url });
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || url.length > 2000) throw Object.assign(new Error('HOST_REJECTED'), { code: 'HOST_REJECTED' });
      if (params.get('openUrlFail')) throw Object.assign(new Error('HOST_UNAVAILABLE'), { code: 'HOST_UNAVAILABLE' });
      const list = box()?.querySelector('#mh-toasts');
      if (!list) return;
      const t = document.createElement('div');
      t.textContent = `openUrl → ${url}`; // text only
      t.style.cssText = 'margin-top:4px;padding:4px 6px;border-radius:6px;border-left:3px solid #bb9af7;background:#2a2b3d;white-space:pre-wrap;overflow-wrap:anywhere';
      list.prepend(t);
      while (list.children.length > 5) list.lastElementChild?.remove();
    },
    toast: async (req: { kind: string; message: string }) => {
      logCall('toast', req);
      const list = box()?.querySelector('#mh-toasts');
      if (!list) return;
      const t = document.createElement('div');
      t.textContent = req.message; // text only, like the host
      t.style.cssText = `margin-top:4px;padding:4px 6px;border-radius:6px;border-left:3px solid ${req.kind === 'error' ? '#f7768e' : req.kind === 'success' ? '#9ece6a' : '#7dcfff'};background:#2a2b3d;white-space:pre-wrap;overflow-wrap:anywhere`;
      list.prepend(t);
      while (list.children.length > 5) list.lastElementChild?.remove();
    },
    // The chat field is simulated by the preview server: open /chat in another tab to see what compose put there, and
    // whether anything ever tried to SEND (prompt, startSession, or a `send` flag on compose).
    //   ?noCompose=1    the host has no compose at all (older host)      ?composeFail=1   compose rejects (UNSUPPORTED)
    compose: async (req: { text: string; mode?: string; send?: unknown }) => {
      if (new URLSearchParams(location.search).get('composeFail')) throw Object.assign(new Error('compose refused'), { code: 'UNSUPPORTED' });
      const r = await fetch('/chat/compose', { method: 'POST', body: JSON.stringify(req) });
      if (!r.ok) throw Object.assign(new Error(await r.text()), { code: 'INVALID_ARGUMENT' });
    },
    prompt: async (req: unknown) => { await fetch('/chat/attempt', { method: 'POST', body: JSON.stringify({ what: 'prompt', req }) }); return { sent: false }; },
    startSession: async (req: unknown) => { await fetch('/chat/attempt', { method: 'POST', body: JSON.stringify({ what: 'startSession', req }) }); return { sessionId: 'x', sent: false }; },
  };
  if (noCompose) delete (host as { compose?: unknown }).compose;
  return host;
};
