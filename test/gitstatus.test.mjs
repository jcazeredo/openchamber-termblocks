import assert from 'node:assert/strict';
import { test } from 'node:test';

import { branchLabel, gitTitle, parseGitStatus, parseHeader } from '../src/core/gitstatus.ts';

const P = (s, t) => parseGitStatus(s, t);
const pick = (g, ...k) => Object.fromEntries(k.map((x) => [x, g[x]]));

test('header: branch with upstream, ahead/behind, gone, none, unborn, detached', () => {
  assert.deepEqual(parseHeader('main...origin/main'), { branch: 'main', detached: false, unborn: false, upstream: 'origin/main', gone: false, ahead: 0, behind: 0 });
  assert.deepEqual(pick(parseHeader('main...origin/main [ahead 3]'), 'ahead', 'behind'), { ahead: 3, behind: 0 });
  assert.deepEqual(pick(parseHeader('main...origin/main [behind 12]'), 'ahead', 'behind'), { ahead: 0, behind: 12 });
  assert.deepEqual(pick(parseHeader('main...origin/main [ahead 1, behind 2]'), 'ahead', 'behind'), { ahead: 1, behind: 2 });
  assert.deepEqual(pick(parseHeader('feature/x-1...origin/feature/x-1 [gone]'), 'branch', 'upstream', 'gone', 'ahead'), { branch: 'feature/x-1', upstream: 'origin/feature/x-1', gone: true, ahead: 0 });
  assert.deepEqual(pick(parseHeader('topic'), 'branch', 'upstream', 'detached'), { branch: 'topic', upstream: null, detached: false });
  assert.deepEqual(pick(parseHeader('No commits yet on main'), 'branch', 'unborn', 'upstream'), { branch: 'main', unborn: true, upstream: null });
  assert.deepEqual(pick(parseHeader('Initial commit on master'), 'branch', 'unborn'), { branch: 'master', unborn: true }, 'older git');
  assert.deepEqual(pick(parseHeader('No commits yet on main...origin/main [gone]'), 'branch', 'unborn', 'upstream', 'gone'), { branch: 'main', unborn: true, upstream: 'origin/main', gone: true });
  assert.deepEqual(pick(parseHeader('HEAD (no branch)'), 'branch', 'detached', 'upstream'), { branch: null, detached: true, upstream: null });
  assert.equal(parseHeader('Café-é/日本...origin/Café-é/日本').branch, 'Café-é/日本', 'unicode names');
  assert.equal(parseHeader('a.b.c...origin/a.b.c').branch, 'a.b.c', 'dots inside a name');
});

test('header: junk is not a header (no throw)', () => {
  for (const h of ['', 'fatal: not a git repository', 'two words', 'main...origin/main [sideways 3]', 'main...origin/main [ahead x]', 'a b...c', 'bad\x00name', 'main [ahead 1', '[ahead 1]']) {
    assert.equal(parseHeader(h), null, JSON.stringify(h));
  }
});

test('status: counts modified, new and conflicts; ignored and junk lines are not counted', () => {
  const text = [
    '## main...origin/main [ahead 1, behind 2]',
    ' M a.txt', 'M  b.txt', 'MM c.txt', 'A  d.txt', 'AM e.txt', ' D f.txt', 'D  g.txt', 'R  old name -> new name', 'RM x -> y', 'C  copy -> c2', 'T  typechange', ' T t2',
    '?? new1', '?? new2', '?? "quoted name"', '!! ignored.log',
    'UU both', 'AA added', 'DD deleted', 'AU a', 'UA b', 'DU c', 'UD d',
    '', 'x', '? ', 'zz bad', '#comment',
  ].join('\n') + '\n';
  const g = P(text);
  assert.equal(g.repo, true);
  assert.deepEqual(pick(g, 'modified', 'untracked', 'conflicts', 'ahead', 'behind', 'truncated'), { modified: 12, untracked: 3, conflicts: 7, ahead: 1, behind: 2, truncated: false });
});

test('status: clean repository, header only, with or without a final newline and with CRLF', () => {
  for (const t of ['## main\n', '## main', '## main...origin/main\r\n', '## main\n\n']) {
    const g = P(t);
    assert.equal(g.repo, true, JSON.stringify(t));
    assert.deepEqual(pick(g, 'modified', 'untracked', 'conflicts'), { modified: 0, untracked: 0, conflicts: 0 });
  }
  assert.equal(P('## main...origin/main\r\n').upstream, 'origin/main');
});

test('status: names with spaces, quotes, arrows, unicode and leading dashes are only counted', () => {
  const g = P('## main\n M a b c.txt\n M "q \\"x\\""\n?? café 日本 😀.txt\n?? -rf\n?? ## fake header\n M ## fake\nR  a -> b c\n');
  assert.deepEqual(pick(g, 'modified', 'untracked', 'conflicts'), { modified: 4, untracked: 3, conflicts: 0 });
});

test('status: not a repository / not git output / empty', () => {
  for (const t of ['', 'fatal: not a git repository (or any of the parent directories): .git\n', 'git: command not found', ' M a.txt\n', '#! main\n', '## \n', '## HEAD (no branch) [weird]\n']) {
    assert.deepEqual(P(t), { repo: false }, JSON.stringify(t));
  }
});

test('status: detached HEAD, unborn branch, truncated answer', () => {
  const d = P('## HEAD (no branch)\n M x\n');
  assert.deepEqual(pick(d, 'branch', 'detached', 'modified'), { branch: null, detached: true, modified: 1 });
  const u = P('## No commits yet on main\n?? first.txt\nA  staged.txt\n');
  assert.deepEqual(pick(u, 'branch', 'unborn', 'untracked', 'modified'), { branch: 'main', unborn: true, untracked: 1, modified: 1 });
  assert.equal(P('## main\n M a\n', true).truncated, true);
});

test('status: a huge answer (200 000 entries) is counted fast and exactly', () => {
  const lines = ['## main...origin/main [ahead 2]'];
  for (let i = 0; i < 100_000; i++) lines.push(` M dir/file-${i}.txt`);
  for (let i = 0; i < 100_000; i++) lines.push(`?? dir/new-${i}.txt`);
  const text = `${lines.join('\n')}\n`;
  const t0 = performance.now();
  const g = P(text);
  const ms = performance.now() - t0;
  assert.deepEqual(pick(g, 'modified', 'untracked', 'ahead'), { modified: 100_000, untracked: 100_000, ahead: 2 });
  assert.ok(ms < 500, `${ms.toFixed(0)} ms`);
});

test('status: fuzz (random lines never throw and always give a well-formed answer)', () => {
  let seed = 99;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const bits = ['## ', 'main', '...', 'origin/x', ' [ahead 1', ', behind 2]', '\n', '\r', ' M ', '?? ', '!! ', 'UU ', 'x', ' ', '😀', '\u0000', 'No commits yet on ', 'HEAD (no branch)'];
  for (let n = 0; n < 5000; n++) {
    let s = rnd() < 0.7 ? '## main\n' : '';
    const len = Math.floor(rnd() * 12);
    for (let i = 0; i < len; i++) s += bits[Math.floor(rnd() * bits.length)];
    const g = P(s);
    if (g.repo) {
      for (const k of ['modified', 'untracked', 'conflicts', 'ahead', 'behind']) assert.ok(Number.isInteger(g[k]) && g[k] >= 0, `${k} in ${JSON.stringify(s)}`);
    } else assert.deepEqual(g, { repo: false });
  }
});

test('labels and tooltip are plain text', () => {
  const g = P('## <img/src=x/onerror=alert(1)>...origin/main [ahead 1]\n M a\n?? b\n');
  // an angle bracket is a legal character in a ref here; it must come out as text only (the panel sets textContent / title)
  assert.equal(g.repo, true);
  assert.equal(branchLabel(g), '<img/src=x/onerror=alert(1)>');
  assert.match(gitTitle(g), /1 modified · 1 new · 1 ahead/);
  assert.equal(branchLabel(P('## HEAD (no branch)\n')), 'detached');
  assert.equal(branchLabel(P('## No commits yet on dev\n')), 'dev (no commits)');
  assert.match(gitTitle(P('## main\n')), /clean$/);
  assert.match(gitTitle(P('## main\n M a\n', true)), /1 or more modified/);
  assert.match(gitTitle(P('## m...o/m [gone]\n')), /upstream o\/m is gone/);
});
