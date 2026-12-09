import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { decodeCwd, encodeCwd } from '../src/core/cwd.ts';
import { createStreamParser } from '../src/service/stream.ts';

// The hooks (service/shell/init.zsh, init.bash) percent-encode the folder in the D marker with printf; core/cwd.ts does the same in
// TypeScript and decodes it. These tests run the REAL hook function in each shell the machine has (bash 3.2 included) over hostile names.
const NAMES = ['plain', 'sp ace', 'nl\ndir', 'cr\rdir', 'esc\x1bdir', 'esc-st\x1b\\dir', 'can\x18dir', 'sub\x1adir', 'bel\x07dir', 'tab\tdir', 'semi;colon', 'pct%41', 'pct%', 'é ü 日本 😀', 'del\x7fdir', 'ctl\x01\x1f', ';%;', 'quote\'"`$x'];
const root = mkdtempSync(join(tmpdir(), 'termblocks-cwdhooks-'));
const here = new URL('../service/shell/', import.meta.url).pathname;
const shells = [['zsh', '/bin/zsh', 'zsh'], ['bash 3.2 (system)', '/bin/bash', 'bash'], ['bash (homebrew)', '/opt/homebrew/bin/bash', 'bash'], ['bash (usr/local)', '/usr/local/bin/bash', 'bash']];

for (const [label, bin, kind] of shells) {
  test(`hook ${label}: the folder in the D marker is encoded exactly like core/cwd.ts, and decodes back to the real folder`, { skip: !existsSync(bin) }, () => {
    const dirs = NAMES.map((n, i) => { const d = join(root, `${bin.replaceAll('/', '_')}`, `${kind}-${i}-${n}`); mkdirSync(d, { recursive: true }); return d; });
    const script = kind === 'zsh'
      ? `source '${here}init.zsh' >/dev/null 2>&1\nfor d in "$@"; do cd "$d"; __oc_cwd; printf '%s\\0' "$REPLY"; done`
      : `source '${here}init.bash' >/dev/null 2>&1\nfor d in "$@"; do cd "$d"; __oc_cwd; printf '%s\\0' "$__oc_cwd_out"; done`;
    const args = kind === 'zsh' ? ['-f', '-c', script, 'x', ...dirs] : ['--noprofile', '--norc', '-c', script, 'x', ...dirs];
    const r = spawnSync(bin, args, { timeout: 20000, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, LANG: 'en_US.UTF-8' } });
    assert.equal(r.status, 0, r.stderr);
    const got = r.stdout.split('\0').slice(0, -1);
    assert.equal(got.length, dirs.length);
    got.forEach((g, i) => {
      // macOS may report /private/var for /var: compare through the same prefix by taking what is after the temp root
      const real = g.indexOf(`${kind}-${i}-`);
      const want = encodeCwd(dirs[i]);
      assert.equal(g.slice(real), want.slice(want.indexOf(`${kind}-${i}-`)), `${label}: ${JSON.stringify(NAMES[i])}`);
      assert.ok(!/[\u0000-\u001f\u007f;]/.test(g), 'nothing that breaks the marker');
      assert.equal(decodeCwd(g).slice(decodeCwd(g).indexOf(`${kind}-${i}-`)), `${kind}-${i}-${NAMES[i]}`, 'round trip');
    });
  });
}

// A folder of 3000 characters (PATH_MAX allows 4096 on Linux, the Mac only 1024: so $PWD is set by hand), hostile characters mixed in: the REAL hook
// writes the marker, the REAL parser reads it, and the block closes with the exact folder, in whole and in small pieces.
const LONG = `/${'dir;%\n\x1b'.repeat(560)}${'é'.repeat(100)}`.slice(0, 3000);
for (const [label, bin, kind] of shells) {
  test(`hook ${label} + parser: a 3000-character hostile folder in the D marker closes the block with the exact folder`, { skip: !existsSync(bin) }, () => {
    const script = kind === 'zsh'
      ? `source '${here}init.zsh' >/dev/null 2>&1\nPWD="$1"; __oc_precmd 2>/dev/null`
      : `source '${here}init.bash' >/dev/null 2>&1\nPWD="$1"; __oc_precmd 2>/dev/null`;
    const args = kind === 'zsh' ? ['-f', '-c', script, 'x', LONG] : ['--noprofile', '--norc', '-c', script, 'x', LONG];
    const r = spawnSync(bin, args, { timeout: 20000, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, LANG: 'en_US.UTF-8' } });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.length > 3000 && r.stdout.length < 16_000, `${r.stdout.length}`);
    for (const n of [0, 1, 64, 4096]) {
      const got = [];
      const feed = createStreamParser({ output: () => {}, cmdStart: () => {}, cmdEnd: (c, d) => got.push([c, d]), fullscreen: () => {}, snapshot: () => {} });
      const wire = r.stdout;
      if (n === 0) feed(wire); else for (let i = 0; i < wire.length; i += n) feed(wire.slice(i, i + n));
      assert.deepEqual(got, [[0, LONG]], `${label} chunk ${n}`);
    }
  });
}
