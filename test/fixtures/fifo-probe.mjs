// Child process for the FIFO tests: runs one of the service's file readers on a path and prints what it returned.
// If the reader blocked (the bug), the parent's timeout kills this process and the test fails.
// usage: node fifo-probe.mjs regular <path> | node fifo-probe.mjs store <dir> | node fifo-probe.mjs complete <dir> <line>
import { readRegularFile } from '../../src/service/safefile.ts';
import { openStore, writeFileAtomic } from '../../src/service/store.ts';
import { createCompleter } from '../../src/service/complete.ts';
import { dirname, basename } from 'node:path';
import { lstatSync, readFileSync } from 'node:fs';

const [mode, target, extra] = process.argv.slice(2);
const t0 = Date.now();
if (mode === 'regular') {
  const r = readRegularFile(target, 2 * 1024 * 1024, true);
  console.log(JSON.stringify({ ok: r.ok, reason: r.ok ? '' : r.reason, ms: Date.now() - t0 }));
} else if (mode === 'atomic') { // writes `x` over <target> (a FIFO) the way the service writes config.json
  await writeFileAtomic(dirname(target), basename(target), '{"shell":"bash"}');
  const st = lstatSync(target);
  console.log(JSON.stringify({ regular: st.isFile(), fifo: st.isFIFO(), mode: st.mode & 0o777, content: readFileSync(target, 'utf8'), ms: Date.now() - t0 }));
} else if (mode === 'complete') { // Tab completion inside <target>, where a FIFO / a device sits among the files
  const r = await createCompleter().complete(extra, extra.length, { cwd: target, home: target, snapshot: null, envPath: '' });
  console.log(JSON.stringify({ items: r.items.map((i) => [i.text, i.kind]), partial: r.partial, ms: Date.now() - t0 }));
} else if (mode === 'store') {
  const st = openStore(target, { produce: () => 'x' });
  const files = st.load();
  console.log(JSON.stringify({ names: [...files.keys()].sort(), empty: [...files].filter(([, v]) => v === '').map(([k]) => k), ms: Date.now() - t0 }));
}
