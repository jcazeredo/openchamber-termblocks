// Local preview of the panel with no OpenChamber:  node scripts/preview/run.mjs [--port 4791] [--cwd /some/dir]
// Builds the panel against a mock host, starts the REAL built service, serves both on 127.0.0.1.
// /svc/* is proxied to the service (adds the bearer token); /clip records what "copy" would put on the clipboard.

import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const PORT = Number(arg('--port', 4791));

const work = mkdtempSync(join(tmpdir(), 'termblocks-preview-'));
await build({
  entryPoints: { main: join(root, 'src/panel/main.ts') }, outdir: work, bundle: true, format: 'iife', platform: 'browser', target: ['es2022'], logLevel: 'warning',
  plugins: [{ name: 'mock-host', setup(b) { b.onResolve({ filter: /^@openchamber\/sdk$/ }, () => ({ path: join(here, 'mock-host.ts') })); } }],
});
const script = readFileSync(join(work, 'main.js'), 'utf8');
const page = readFileSync(join(root, 'src/panel/index.html'), 'utf8').replace('/* XTERM_CSS */', () => readFileSync(join(root, 'node_modules/@xterm/xterm/css/xterm.css'), 'utf8')).replace('<!-- SCRIPT_BUNDLE -->', () => `<script>\n${script}\n</script>`);

const free = () => new Promise((resolve) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const svcPort = await free();
const token = 'preview-token';
// --sample-histfile: a temp $HISTFILE (never the owner's) with made-up commands, so Ctrl-R's "also use the shell's history file"
// can be tried in the preview. It is read only by the service.
// --missing-histfile: $HISTFILE points at a file that does not exist (to see the inert "not available" state without touching the
// owner's real history). Without either flag the service would use the owner's real ~/.zsh_history if the option is turned on.
const sampleHist = process.argv.includes('--sample-histfile') || process.argv.includes('--big-histfile') ? join(work, 'sample_history') : process.argv.includes('--missing-histfile') ? join(work, 'no_such_history') : null;
if (sampleHist && (process.argv.includes('--sample-histfile') || process.argv.includes('--big-histfile'))) writeFileSync(sampleHist, [
  ': 1700000001:0;kubectl get pods -n production', ': 1700000002:0;docker compose up -d --build', ': 1700000003:0;git rebase -i HEAD~5',
  ': 1700000004:0;npm run build && npm test', ': 1700000005:0;ssh deploy@staging.example.com', ': 1700000006:0;rsync -avz ./dist/ deploy@staging:/var/www/',
  ': 1700000007:0;git push origin feature/history-search', ': 1700000008:0;grep -rn "TODO" src/',
].concat(process.argv.includes('--big-histfile') ? Array.from({ length: 3000 }, (_, i) => `: ${1600000000 + i}:0;make target-${i} --jobs ${i % 16} VERBOSE=${i % 2} # synthetic entry ${i}`) : []).join('\n') + '\n');
// --complete-demo: a temp HOME (never the owner's) with folders, programs, an alias and a function, so Tab completion can be tried and
// captured: `cd ~/co` + Tab (one candidate, written at once), `./s` + Tab, `gi` + Tab or `g` + Tab (a menu with several kinds), `ls My` + Tab
// (a name with a space). The shell starts in the demo project folder and reads only this HOME's rc files.
const demo = process.argv.includes('--complete-demo');
const demoHome = join(work, 'demo-home');
const demoProject = join(demoHome, 'project');
if (demo) {
  for (const d of ['code/blocks', 'code/compose', 'Documents/reports', 'project/scripts', 'project/src', 'project/My Folder', 'project/scratch', 'bin']) mkdirSync(join(demoHome, d), { recursive: true });
  for (const f of ['project/README.md', 'project/scr-notes.txt', 'project/My Folder/notes.txt', 'project/src/index.ts']) writeFileSync(join(demoHome, f), '');
  for (const f of ['gitk-demo', 'gitsmoke-demo', 'gizmo-tool']) { writeFileSync(join(demoHome, 'bin', f), '#!/bin/sh\necho demo\n'); chmodSync(join(demoHome, 'bin', f), 0o755); }
  writeFileSync(join(demoHome, 'project', 'scripts', 'build.sh'), '#!/bin/sh\necho build\n'); chmodSync(join(demoHome, 'project', 'scripts', 'build.sh'), 0o755);
  const rc = "alias gs='git status'\nalias gl='git log --oneline'\ngcd() { cd \"$1\" && ls; }\nPS1='$ '\nPROMPT='$ '\n";
  writeFileSync(join(demoHome, '.zshrc'), rc);
  writeFileSync(join(demoHome, '.bashrc'), rc);
  writeFileSync(join(demoHome, '.bash_profile'), '. ~/.bashrc\n');
}
// --git-demo: a temp repository (never the owner's) on branch main with an upstream: 1 ahead, 1 behind, 2 modified, 2 new, so the git line
// above the editor can be seen; the shell starts in it. (More: `cd` out of it and the line goes away; `git checkout --detach` shows "detached".)
const gitDemo = process.argv.includes('--git-demo');
let gitDemoDir = null;
if (gitDemo) {
  const root = join(work, 'git-demo');
  mkdirSync(root, { recursive: true });
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'demo', GIT_AUTHOR_EMAIL: 'demo@example.com', GIT_COMMITTER_NAME: 'demo', GIT_COMMITTER_EMAIL: 'demo@example.com' };
  const G = (cwd, ...a) => execFileSync('git', ['-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...a], { cwd, env, stdio: 'ignore' });
  const bare = join(root, 'remote.git'); const w1 = join(root, 'my-project'); const w2 = join(root, 'other-clone');
  G(root, 'init', '-q', '--bare', bare); G(root, 'clone', '-q', bare, w1);
  writeFileSync(join(w1, 'README.md'), '# demo\n'); writeFileSync(join(w1, 'app.js'), 'console.log(1)\n'); writeFileSync(join(w1, 'util.js'), 'x\n');
  G(w1, 'add', '.'); G(w1, 'commit', '-qm', 'first'); G(w1, 'push', '-q', '-u', 'origin', 'main');
  G(root, 'clone', '-q', bare, w2); writeFileSync(join(w2, 'remote.txt'), 'r\n'); G(w2, 'add', '.'); G(w2, 'commit', '-qm', 'remote work'); G(w2, 'push', '-q');
  writeFileSync(join(w1, 'local.txt'), 'l\n'); G(w1, 'add', '.'); G(w1, 'commit', '-qm', 'local work'); G(w1, 'fetch', '-q');
  writeFileSync(join(w1, 'app.js'), 'console.log(2)\n'); writeFileSync(join(w1, 'util.js'), 'y\n'); writeFileSync(join(w1, 'notes.txt'), 'n\n'); writeFileSync(join(w1, 'todo.txt'), 't\n');
  gitDemoDir = w1;
}
const defaultCwd = gitDemoDir ?? (demo ? demoProject : process.env.HOME);
const startSvc = () => spawn(process.execPath, [join(root, 'service/main.js')], {
  env: { PATH: demo ? `${join(demoHome, 'bin')}:${process.env.PATH}` : process.env.PATH, HOME: demo ? demoHome : process.env.HOME, OPENCHAMBER_SERVICE_PORT: String(svcPort), OPENCHAMBER_SERVICE_TOKEN: token, OPENCHAMBER_SERVICE_DATA_DIR: join(work, 'data'), ...(sampleHist ? { HISTFILE: sampleHist } : {}) },
  stdio: ['ignore', 'inherit', 'inherit'],
});
let svc = startSvc();
// Preview-only controls (the browser tool cannot run scripts in the page):
//   POST /restart-service  stops the service and starts a new one on the same port (like OpenChamber restarting it)
//   POST /dir  (body = a path)  changes the directory the mock host reports through onDirectory; GET /dir reads it
let projectDir = arg('--cwd', defaultCwd);

// The simulated chat field (see mock-host.ts): what compose put there, every call, and any attempt to SEND.
const chat = { text: '', calls: [], attempts: [] };
const hostLog = [];
const chatPage = `<!doctype html><meta charset="utf-8"><title>Chat (simulated)</title>
<style>body{font:14px system-ui;background:#16161e;color:#c0caf5;margin:16px}pre{white-space:pre-wrap;background:#1f2030;border:1px solid #2e3048;border-radius:8px;padding:12px;min-height:90px}
.ok{color:#9ece6a}.bad{color:#f7768e;font-weight:700}small{color:#7f87a8}button{font:inherit}</style>
<h3>Chat field (simulated by the preview)</h3><div id=status></div><pre id=text></pre><small id=calls></small><p><button onclick="fetch('/chat/clear',{method:'POST'})">clear</button></p>
<script>const tick=async()=>{const j=await (await fetch('/chat.json')).json();
document.getElementById('text').textContent=j.text||'(empty)';
document.getElementById('status').innerHTML=j.attempts.length?'<span class=bad>WARNING: something tried to SEND: '+j.attempts.map(a=>a.what).join(', ')+'</span>':'<span class=ok>Nothing tried to send. The text below was only put in the field.</span>';
document.getElementById('calls').textContent=j.calls.length+' call(s) to compose: '+j.calls.map(c=>c.mode||'append').join(', ')+' · '+j.text.length+' characters';};
tick();setInterval(tick,500)</script>`;
let lastClip = '';
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' ) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
  if (url.pathname === '/chat') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(chatPage); }
  if (url.pathname === '/chat.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(chat)); }
  if (url.pathname.startsWith('/chat/') && req.method === 'POST') {
    let b = ''; req.on('data', (c) => (b += c));
    await new Promise((r) => req.on('end', r));
    if (url.pathname === '/chat/clear') { chat.text = ''; chat.calls = []; chat.attempts = []; res.writeHead(200); return res.end('ok'); }
    let body = {}; try { body = JSON.parse(b || '{}'); } catch { /* ignore */ }
    if (url.pathname === '/chat/attempt') { chat.attempts.push({ what: body.what }); res.writeHead(200); return res.end('noted'); }
    if (url.pathname === '/chat/compose') {
      const t = typeof body.text === 'string' ? body.text.trim() : '';
      if (!t || t.length > 16000) { res.writeHead(400); return res.end(`compose text must be 1-16000 characters after trim (got ${t.length})`); }
      if ('send' in body) chat.attempts.push({ what: 'compose with a send flag' });
      chat.calls.push({ mode: body.mode, length: t.length });
      chat.text = body.mode === 'replace' ? body.text : chat.text ? `${chat.text}\n\n${body.text}` : body.text; // append is the host's default
      res.writeHead(200); return res.end('ok');
    }
  }
  // What the panel asked of the host (toast, badge): POST from the mock host, GET to read it (JSON, newest last).
  if (url.pathname === '/host-log') {
    if (req.method === 'POST') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { hostLog.push(JSON.parse(b)); if (hostLog.length > 200) hostLog.shift(); } catch { /* ignore */ } res.writeHead(200); res.end('ok'); }); return; }
    res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(hostLog));
  }
  if (url.pathname === '/dir') {
    if (req.method === 'POST') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { projectDir = b.trim() || projectDir; res.end(projectDir); }); return; }
    res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(projectDir);
  }
  if (url.pathname === '/restart-service' && req.method === 'POST') {
    const old = svc;
    await new Promise((resolve) => { old.once('exit', resolve); old.kill('SIGTERM'); setTimeout(resolve, 5000); });
    svc = startSvc();
    res.writeHead(200); return res.end('restarted');
  }
  if (url.pathname === '/clip') {
    if (req.method === 'POST') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { lastClip = b; res.end('ok'); }); return; }
    res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(lastClip);
  }
  if (url.pathname.startsWith('/svc/')) {
    let body = ''; req.on('data', (c) => (body += c));
    await new Promise((r) => req.on('end', r));
    // The service may still be starting (or restarting): that is a 502 for the page, never the end of the preview server.
    try {
      const r = await fetch(`http://127.0.0.1:${svcPort}${url.pathname.slice(4)}${url.search}`, { method: req.method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: req.method === 'GET' ? undefined : body || undefined });
      res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(await r.text());
    } catch { res.writeHead(502, { 'content-type': 'application/json' }); return res.end('{"error":"service not reachable"}'); }
  }
  res.writeHead(404); res.end();
});
server.listen(PORT, '127.0.0.1', () => console.log(`preview: http://127.0.0.1:${PORT}/?cwd=${encodeURIComponent(arg('--cwd', defaultCwd))}`));
const bye = () => { svc.once('exit', () => process.exit(0)); svc.kill('SIGTERM'); server.close(); setTimeout(() => process.exit(0), 4000); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
