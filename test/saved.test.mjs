import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  checkInput, COMMAND_MAX, ID_RE, MAX_SAVED, moreLabel, NAME_MAX, normalizeNewlines, PALETTE_MAX, parseSaved, parseSavedAnswer, previewCommand, remove, SAVED_FILE, secretHints, serializeSaved, upsert,
} from '../src/core/saved.ts';
import { createSavedService } from '../src/service/saved.ts';

const tmp = () => mkdtempSync(join(tmpdir(), 'termblocks-saved-'));
let seq = 0;
const mk = () => `c${(++seq).toString(16).padStart(12, '0')}`;
// Fake secrets in the SHAPE the detector looks for, put together here at run time in pieces: the repository never holds a string that a secret scanner would flag.
const FAKE = {
  github: ['gh', 'p_', 'abcdefghijklmnopqrstuvwxyz', '0123'].join(''),
  aws: ['AK', 'IA', 'ABCDEFGHIJ', 'KLMNOP'].join(''),
  openai: ['s', 'k-', 'abcdefghijklmnop', 'qrstuv'].join(''),
  pem: ['-----BEGIN RSA ', 'PRIVATE', ' KEY-----'].join(''),
  bearer: ['abcdefgh', '12345678'].join(''),
};
const sample = (o = {}) => ({ id: 'c0123456789ab', name: 'deploy', command: 'ssh {{host}} ls', createdAt: 1, updatedAt: 2, ...o });

// ---- pure: checking what a client sends -------------------------------------------------------------------------------------------------

test('saved: checkInput: types, trimming, lengths, control characters; multi-line commands are allowed', () => {
  assert.deepEqual(checkInput('  deploy  ', 'ssh {{host}}\n'), { ok: true, name: 'deploy', command: 'ssh {{host}}' });
  assert.deepEqual(checkInput('x', 'a\n\n  b\tc  \n\n'), { ok: true, name: 'x', command: 'a\n\n  b\tc' }, 'inner lines and tabs stay; trailing blank lines go');
  for (const [n, c] of [[1, 'x'], ['x', 2], [null, 'x'], ['x', undefined], [{}, 'x'], ['x', ['a']], ['x', null]]) assert.equal(checkInput(n, c).ok, false);
  assert.equal(checkInput('   ', 'x').ok, false);
  assert.equal(checkInput('x', '  \n ').ok, false);
  assert.equal(checkInput('a'.repeat(NAME_MAX), 'x').ok, true);
  assert.equal(checkInput('a'.repeat(NAME_MAX + 1), 'x').ok, false);
  assert.equal(checkInput('x', 'c'.repeat(COMMAND_MAX)).ok, true);
  assert.equal(checkInput('x', 'c'.repeat(COMMAND_MAX + 1)).ok, false);
  for (const bad of ['a\nb', 'a\rb', 'a\u0000b', 'a\u001bb', 'a\u007fb', 'a b']) assert.equal(checkInput(bad, 'x').ok, false, `name ${JSON.stringify(bad)}`);
  for (const bad of ['a\rb', 'a\u0000b', 'a\u001b[31mb', 'a\u007fb', 'a b', 'a\u0008b']) assert.equal(checkInput('x', bad).ok, false, `command ${JSON.stringify(bad)}`);
  assert.equal(checkInput('日本語 🎉', 'echo 日本語 🎉').ok, true);
});

test('saved: parseSaved / serializeSaved round-trip; strict about the file, forgiving about one bad item', () => {
  const list = [sample(), sample({ id: 'cabcdef012345', name: 'two', command: 'a\nb' })];
  const back = parseSaved(serializeSaved(list));
  assert.deepEqual(back, { commands: list, dropped: 0 });
  assert.deepEqual(Object.keys(JSON.parse(serializeSaved(list))), ['v', 'commands']);
  for (const bad of ['', 'nope', '[]', 'null', '1', '{}', '{"v":2,"commands":[]}', '{"v":1}', '{"v":1,"commands":{}}', '{"v":"1","commands":[]}']) assert.equal(parseSaved(bad), null, bad);
  const mixed = JSON.stringify({ v: 1, extra: 'ignored', commands: [sample({ extra: 1 }), 5, null, { id: 'nope', name: 'x', command: 'y' }, sample({ id: 'cffffffffffff', name: '' }), sample()] });
  const p = parseSaved(mixed);
  assert.equal(p.commands.length, 1, 'the duplicate id and the invalid items are dropped');
  assert.equal(p.dropped, 5);
  assert.deepEqual(Object.keys(p.commands[0]).sort(), ['command', 'createdAt', 'id', 'name', 'updatedAt'], 'unknown fields are not kept');
  const many = JSON.stringify({ v: 1, commands: Array.from({ length: MAX_SAVED + 30 }, (_, i) => sample({ id: `c${i.toString(16).padStart(12, '0')}` })) });
  assert.equal(parseSaved(many).commands.length, MAX_SAVED);
  assert.equal(parseSaved(JSON.stringify({ v: 1, commands: [sample({ createdAt: 'x', updatedAt: -1 })] })).commands[0].createdAt, 0, 'bad times become 0');
  assert.equal(parseSaved('{"v":1,"commands":[]}'.padEnd(5 * 1024 * 1024, ' ')), null, 'a file bigger than 4 MB is not ours');
});

test('saved: parseSavedAnswer: the panel re-checks every item the service sends', () => {
  const a = parseSavedAnswer({ v: 1, persistent: true, commands: [sample(), { id: 'bad' }, 7, sample({ command: '\u001b[2J' })], bad: 2 });
  assert.equal(a.commands.length, 1);
  assert.equal(a.persistent, true);
  assert.equal(a.bad, 2);
  assert.equal(parseSavedAnswer(null), null);
  assert.equal(parseSavedAnswer({ commands: [], persistent: 'yes' }), null);
  assert.equal(parseSavedAnswer({ commands: 'x', persistent: true }), null);
  assert.equal(parseSavedAnswer({ commands: [], persistent: false, bad: -4 }).bad, 0);
});

test('saved: upsert / remove: ids are made by the service, newest first, limit 200, update keeps id and createdAt', () => {
  let list = [];
  const r1 = upsert(list, { name: 'a', command: 'echo a' }, 100, mk);
  assert.equal(r1.ok, true);
  assert.match(r1.item.id, ID_RE);
  assert.deepEqual([r1.item.createdAt, r1.item.updatedAt], [100, 100]);
  list = r1.commands;
  const r2 = upsert(list, { name: 'b', command: 'echo b', id: undefined }, 200, mk);
  list = r2.commands;
  assert.deepEqual(list.map((x) => x.name), ['b', 'a']);
  const u = upsert(list, { id: r1.item.id, name: 'a2', command: 'echo a2' }, 300, mk);
  assert.equal(u.ok, true);
  assert.deepEqual([u.item.id, u.item.createdAt, u.item.updatedAt, u.item.name], [r1.item.id, 100, 300, 'a2']);
  assert.deepEqual(u.commands.map((x) => x.name), ['b', 'a2'], 'an update keeps its place');
  assert.equal(upsert(list, { id: 'c000000000000', name: 'x', command: 'y' }, 1, mk).status, 404);
  assert.equal(upsert(list, { id: 'not-an-id', name: 'x', command: 'y' }, 1, mk).status, 400);
  assert.equal(upsert(list, { id: 5, name: 'x', command: 'y' }, 1, mk).status, 400);
  assert.equal(upsert(list, { name: '', command: 'y' }, 1, mk).status, 400);
  assert.equal(list.length, 2, 'the input list is never changed');
  assert.equal(remove(list, 'c000000000000').status, 404);
  assert.equal(remove(list, 7).status, 400);
  assert.equal(remove(list, r1.item.id).commands.length, 1);
  let full = [];
  for (let i = 0; i < MAX_SAVED; i++) full = upsert(full, { name: `n${i}`, command: 'x' }, i, mk).commands;
  assert.equal(full.length, MAX_SAVED);
  const over = upsert(full, { name: 'one more', command: 'x' }, 1, mk);
  assert.deepEqual([over.ok, over.status], [false, 409]);
  assert.equal(upsert(full, { id: full[5].id, name: 'still can update', command: 'x' }, 1, mk).ok, true);
  const dup = upsert([sample({ id: 'c000000000001' })], { name: 'x', command: 'y' }, 1, () => 'c000000000001');
  assert.equal(dup.status, 409, 'an id that keeps colliding is refused, not reused');
});

test('saved: secretHints warns about the obvious, never about a {{parameter}} value, and never blocks (the original cases)', () => {
  for (const c of [
    `curl -H "Authorization: Bearer ${FAKE.bearer}" x`, 'export API_KEY=abc123', 'mysql --password=hunter2 -u root', 'mysql --password hunter2',
    'git clone https://user:pa55@github.com/x/y', `echo ${FAKE.github}`, `aws ${FAKE.aws}`, 'TOKEN=abc ./run', 'password: swordfish', FAKE.openai,
    FAKE.pem,
  ]) assert.ok(secretHints(c).length > 0, c);
  for (const c of ['ssh {{host}}', 'export API_KEY={{key}}', 'mysql --password={{pw}}', 'curl -H "Authorization: Bearer {{token}}" x', 'ls -la', 'git log --oneline', 'echo tokenize', 'docker ps --format {{.Names}}']) assert.deepEqual(secretHints(c), [], c);
});

test('saved: secretHints: names with a prefix (_ is not a boundary): GITHUB_TOKEN, NPM_TOKEN, DB_PASSWORD, OPENAI_API_KEY, AWS_SECRET_ACCESS_KEY…', () => {
  for (const c of [
    'GITHUB_TOKEN=abc', 'export GITHUB_TOKEN=abc', 'NPM_TOKEN=abc npm publish', 'DB_PASSWORD=abc ./run', 'MY_PASSWORD=abc', 'OPENAI_API_KEY=abc python x.py', 'AWS_SECRET_ACCESS_KEY=abc aws s3 ls',
    'export AWS_SECRET_ACCESS_KEY="abc"', 'X-Api-Key: abc', 'GH_TOKEN: abc', 'db_password = abc', 'SECRET_KEY=abc',
  ]) assert.ok(secretHints(c).length > 0, c);
  for (const c of ['GITHUB_TOKEN={{t}}', 'export NPM_TOKEN={{npm}}', 'DB_PASSWORD={{pw}} ./run', 'OPENAI_API_KEY={{k}}', 'TOKEN_FILE=/run/secrets/x', 'API_KEY_PATH=/x', 'echo "GITHUB_TOKEN"']) assert.deepEqual(secretHints(c), [], c);
});

test('saved: secretHints: tool options: -p (mysql, docker login, sshpass), curl -u user:pass, redis-cli -a, npm _authToken, gh --with-token', () => {
  for (const c of [
    'mysql -u root -phunter2', 'mysql -u root -p hunter2', 'mysqldump -p hunter2 db', 'docker login -u me -p hunter2', 'docker login -p hunter2 registry.example.com', 'podman login -u me -p hunter2', 'sshpass -p hunter2 ssh host',
    'curl -u user:pass https://x', 'curl --user user:pass https://x', 'curl --user=user:pass https://x', 'curl -s https://x -u "user:pass"', 'wget --http-password=hunter2 x', 'redis-cli -a hunter2', 'redis-cli -h host -a hunter2 ping',
    'npm config set //registry.npmjs.org/:_authToken=abc123', '//registry.npmjs.org/:_authToken=abc123', 'echo xyz | gh auth login --with-token', 'gh auth login --with-token < token.txt',
  ]) assert.ok(secretHints(c).length > 0, c);
});

test('saved: secretHints: no false alarm for the look-alikes: --author, AUTHOR, mkdir -p, ssh -p 22, --no-password, a prompt for a password, {{parameters}}', () => {
  for (const c of [
    'git log --author=me', 'git log --author me', 'AUTHOR=me', 'export AUTHOR=me', 'git commit --author="Me <me@x>"', 'authorize=yes ./run', 'mkdir -p dir', 'ssh -p 22 host', 'ssh -p {{port=22}} host', 'tar -p -xf a.tar', 'mysql -p', 'mysql -u root -p',
    'psql --no-password db', 'docker login --password-stdin', 'docker login -u me', 'docker run -p 80:80 nginx', 'docker run -p 8080:80 -e FOO=bar x', 'curl -u user https://x', 'curl -u {{user}}:{{pw}} x', 'curl -u me:{{pw}} x', 'curl -s -p https://x',
    'redis-cli -h host ping', 'redis-cli -a {{pw}}', 'docker login -p {{pw}}', 'mysql -p{{pw}}', 'sshpass -p {{pw}} ssh h', 'echo author: me', 'gh auth login', 'gh auth status', 'git config user.name me', 'ls -la',
  ]) assert.deepEqual(secretHints(c), [], c);
});

test('saved: secretHints stays fast on long, repetitive input', () => {
  const t0 = Date.now();
  secretHints('password='.repeat(5000) + 'a'.repeat(100000));
  secretHints('token'.repeat(100000));
  secretHints('curl '.repeat(1600));
  secretHints('docker login '.repeat(700) + ' -p');
  secretHints(`mysql ${'-x '.repeat(2600)}`);
  secretHints('GITHUB_'.repeat(1200));
  assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
});

test('saved: normalizeNewlines (CRLF and a lone CR become LF) and the service still refuses a CR with 400', async () => {
  assert.equal(normalizeNewlines('a\r\nb\rc\nd'), 'a\nb\nc\nd');
  assert.equal(normalizeNewlines('plain'), 'plain');
  assert.equal(checkInput('x', normalizeNewlines('echo 1\r\necho 2')).ok, true);
  assert.equal(checkInput('x', 'echo 1\r\necho 2').ok, false, 'the service side does not normalise: it refuses');
  const s = createSavedService({ dataDir: null });
  assert.equal((await s.save({ name: 'x', command: 'a\r\nb' })).status, 400);
  assert.equal((await s.save({ name: 'a\r\nb', command: 'x' })).status, 400);
});

test('saved: names and commands accept lone surrogates, bidi controls and U+0085 as plain text (documented: they are shown with textContent, never interpreted)', () => {
  for (const x of ['a\ud800b', 'a\u202eb', 'a\u2066b', 'a\u0085b', 'a\u200bb']) {
    assert.equal(checkInput(x, 'echo').ok, true, `name ${JSON.stringify(x)}`);
    assert.equal(checkInput('x', `echo ${x}`).ok, true, `command ${JSON.stringify(x)}`);
  }
});

test('saved: moreLabel: the palette says how many matches it does not draw', () => {
  assert.equal(PALETTE_MAX, 60);
  assert.equal(moreLabel(60, 60), '');
  assert.equal(moreLabel(0, 0), '');
  assert.equal(moreLabel(61, 60), '1 more — type to search');
  assert.equal(moreLabel(200, 60), '140 more — type to search');
  const src = readFileSync(new URL('../src/panel/savedui.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('moreLabel(') && src.includes('PALETTE_MAX') && src.includes("'sp-more'"), 'the palette draws the line');
  assert.ok(src.includes('normalizeNewlines('), 'the form normalises line breaks before saving');
});

test('saved: previewCommand: one line, line breaks shown, cut with an ellipsis', () => {
  assert.equal(previewCommand('a\nb\tc'), 'a ↵ b c');
  assert.equal(previewCommand('x'.repeat(300), 20), `${'x'.repeat(19)}…`);
  assert.equal(previewCommand('short'), 'short');
});

// ---- the service: memory only, files, permissions ----------------------------------------------------------------------------------------

test('saved service: without a data directory nothing is written and the answers say persistent: false', async () => {
  const before = readdirSync(tmpdir()).filter((n) => n.startsWith('termblocks-saved-')).length;
  const s = createSavedService({ dataDir: null });
  assert.deepEqual(s.list(), { v: 1, persistent: false, commands: [], bad: 0 });
  const r = await s.save({ name: 'a', command: 'echo a' });
  assert.equal(r.status, 200);
  assert.equal(r.body.persistent, false);
  assert.equal(r.body.persisted, false);
  assert.equal(s.list().commands.length, 1, 'it still works from memory');
  assert.equal(readdirSync(tmpdir()).filter((n) => n.startsWith('termblocks-saved-')).length, before);
  await s.flush(100);
});

test('saved service: CRUD, files 0600 in a 0700 folder, nothing outside saved-commands, and a new service reads it back', async () => {
  const dir = tmp();
  const s = createSavedService({ dataDir: dir, debounceMs: 0, now: () => 5000 });
  assert.equal(existsSync(join(dir, 'saved-commands', SAVED_FILE)), false, 'nothing is written until something is saved');
  const r = await s.save({ name: 'deploy', command: 'ssh {{host}} "cd {{dir=/srv}} && ls"' });
  assert.equal(r.status, 200);
  assert.equal(r.body.persisted, true);
  assert.match(r.body.item.id, ID_RE);
  const folder = join(dir, 'saved-commands');
  assert.equal(statSync(folder).mode & 0o777, 0o700);
  assert.equal(statSync(join(folder, SAVED_FILE)).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dir), ['saved-commands'], 'only our folder, not termblocks-state');
  assert.deepEqual(readdirSync(folder), [SAVED_FILE], 'no temp file left');
  const u = await s.save({ id: r.body.item.id, name: 'deploy 2', command: 'ls' });
  assert.equal(u.body.item.name, 'deploy 2');
  const second = await s.save({ name: 'other', command: 'pwd' });
  const again = createSavedService({ dataDir: dir, debounceMs: 0 });
  assert.deepEqual(again.list().commands.map((c) => [c.name, c.command]), [['other', 'pwd'], ['deploy 2', 'ls']]);
  assert.equal(again.list().persistent, true);
  const d = await again.delete({ id: second.body.item.id });
  assert.equal(d.status, 200);
  assert.equal(d.body.commands.length, 1);
  assert.equal(createSavedService({ dataDir: dir }).list().commands.length, 1, 'the delete is on disk');
  assert.equal((await again.delete({ id: second.body.item.id })).status, 404);
  assert.equal((await again.delete({})).status, 400);
  assert.equal((await again.save({ name: 'x' })).status, 400);
  assert.equal((await again.save({ id: 'c000000000000', name: 'x', command: 'y' })).status, 404);
  const loose = tmp();
  mkdirSync(join(loose, 'saved-commands'), { mode: 0o755 });
  chmodSync(join(loose, 'saved-commands'), 0o755);
  const s2 = createSavedService({ dataDir: loose, debounceMs: 0 });
  await s2.save({ name: 'a', command: 'b' });
  assert.equal(statSync(join(loose, 'saved-commands')).mode & 0o777, 0o700, 'an existing folder is tightened to 0700');
});

test('saved service: 200 commands is the limit (409), the 201st is not stored, an update still works', async () => {
  const dir = tmp();
  const s = createSavedService({ dataDir: dir, debounceMs: 0 });
  for (let i = 0; i < MAX_SAVED; i++) assert.equal((await s.save({ name: `n${i}`, command: `echo ${i}` })).status, 200);
  const over = await s.save({ name: 'x', command: 'y' });
  assert.equal(over.status, 409);
  assert.match(over.body.error, /200/);
  assert.equal(s.list().commands.length, MAX_SAVED);
  assert.equal((await s.save({ id: s.list().commands[0].id, name: 'renamed', command: 'y' })).status, 200);
  assert.equal(createSavedService({ dataDir: dir }).list().commands.length, MAX_SAVED);
}, { timeout: 60_000 });

test('saved service: a corrupt file is set aside as saved.json.bad and the list starts empty; later saves work', async () => {
  for (const content of ['{ not json', '{"v":9,"commands":[]}', '[]', '']) {
    const dir = tmp();
    const folder = join(dir, 'saved-commands');
    mkdirSync(folder, { mode: 0o700 });
    writeFileSync(join(folder, SAVED_FILE), content, { mode: 0o600 });
    const s = createSavedService({ dataDir: dir, debounceMs: 0 });
    assert.deepEqual(s.list().commands, []);
    assert.equal(s.list().bad, 1, `bad is reported: ${JSON.stringify(content)}`);
    assert.ok(existsSync(join(folder, `${SAVED_FILE}.bad`)), 'kept for the owner to look at');
    assert.equal(existsSync(join(folder, SAVED_FILE)), false);
    assert.equal((await s.save({ name: 'ok', command: 'echo' })).body.bad, 0);
    assert.equal(createSavedService({ dataDir: dir }).list().commands.length, 1);
  }
  const dir = tmp(); // one bad item among good ones: the good ones stay, the file is rewritten clean
  const folder = join(dir, 'saved-commands');
  mkdirSync(folder, { mode: 0o700 });
  writeFileSync(join(folder, SAVED_FILE), JSON.stringify({ v: 1, commands: [sample(), { id: 'zz', name: 'x', command: 'y' }] }), { mode: 0o600 });
  const s = createSavedService({ dataDir: dir, debounceMs: 20 });
  assert.equal(s.list().commands.length, 1);
  assert.equal(s.list().bad, 1);
  await s.flush(2000);
  assert.equal(parseSaved(readFileSync(join(folder, SAVED_FILE), 'utf8')).dropped, 0);
});

test('saved service: a FIFO named saved.json never blocks the service (it is set aside)', { timeout: 20_000 }, async () => {
  const dir = tmp();
  const folder = join(dir, 'saved-commands');
  mkdirSync(folder, { mode: 0o700 });
  const mkfifo = spawn('mkfifo', [join(folder, SAVED_FILE)]);
  await new Promise((r) => mkfifo.once('exit', r));
  const t0 = Date.now();
  const s = createSavedService({ dataDir: dir, debounceMs: 0 });
  assert.ok(Date.now() - t0 < 3000, 'did not wait for a writer');
  assert.deepEqual(s.list().commands, []);
  assert.equal((await s.save({ name: 'a', command: 'b' })).status, 200);
});

test('saved service: a write that fails is reported (persisted: false), the list stays in memory, and the next save retries', async () => {
  const dir = tmp();
  let fail = true;
  const fs = {
    open: (p, f, m) => (fail ? Promise.reject(new Error('disk full')) : import('node:fs/promises').then((x) => x.open(p, f, m))),
    rename: (a, b) => import('node:fs/promises').then((x) => x.rename(a, b)),
    unlink: (p) => import('node:fs/promises').then((x) => x.unlink(p)),
  };
  const s = createSavedService({ dataDir: dir, debounceMs: 5, fs });
  const r = await s.save({ name: 'a', command: 'b' });
  assert.equal(r.status, 200);
  assert.equal(r.body.persisted, false);
  assert.equal(s.list().commands.length, 1);
  fail = false;
  const r2 = await s.save({ name: 'c', command: 'd' });
  assert.equal(r2.body.persisted, true);
  assert.equal(createSavedService({ dataDir: dir }).list().commands.length, 2);
});

test('saved service: kill -9 at random moments in the middle of writes (12 rounds): the file is always whole', { timeout: 120_000 }, async () => {
  const dir = tmp();
  const file = join(dir, 'saved-commands', SAVED_FILE);
  let best = 0;
  for (let round = 0; round < 12; round++) {
    const child = spawn(process.execPath, [new URL('./fixtures/saved-writer.mjs', import.meta.url).pathname, dir], { stdio: ['ignore', 'pipe', 'inherit'] });
    const gone = new Promise((r) => child.once('exit', r));
    try {
      await Promise.race([new Promise((r) => child.stdout.once('data', r)), new Promise((r) => setTimeout(r, 4000))]);
      await new Promise((r) => setTimeout(r, 150 + Math.floor(Math.random() * 700)));
    } finally { child.kill('SIGKILL'); }
    await gone;
    if (!existsSync(file)) continue; // killed before the very first write finished: nothing to check yet
    const p = parseSaved(readFileSync(file, 'utf8'));
    assert.ok(p, `round ${round}: the file parses (a half-written file would not)`);
    assert.equal(p.dropped, 0, `round ${round}: no item is damaged`);
    best = Math.max(best, p.commands.length);
    const again = createSavedService({ dataDir: dir, debounceMs: 0 }); // a start after the crash cleans leftover temp files and loads normally
    assert.equal(again.list().bad, 0);
    assert.equal(readdirSync(join(dir, 'saved-commands')).filter((n) => n.endsWith('.tmp')).length, 0, 'no temp file survives a start');
  }
  assert.ok(best > 0, 'at least one round saw a written file');
});

test('saved: the service code for saved commands has no blocking open (static audit)', () => {
  for (const f of ['saved.ts']) {
    const src = readFileSync(new URL(`../src/service/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    for (const bad of ['writeFileSync', 'appendFileSync', 'readFileSync', 'createWriteStream', 'createReadStream', 'copyFileSync', 'writeSync', 'openSync(', 'eval(', 'new Function', 'spawn', 'exec(']) assert.ok(!src.includes(bad), `${f} uses ${bad}`);
  }
  const main = readFileSync(new URL('../src/service/main.ts', import.meta.url), 'utf8');
  assert.ok(main.includes("url.pathname === '/saved'"), 'the route exists');
  const auth = main.indexOf('req.headers.authorization !== `Bearer ${token}`');
  assert.ok(auth !== -1 && auth < main.indexOf("url.pathname === '/saved'"), 'the token is checked before the saved routes');
});
