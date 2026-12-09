// Child process for the kill -9 test: rewrites one big file again and again through the real store writer.
// usage: node atomic-writer.mjs <dir>
import { openStore } from '../../src/service/store.ts';

const store = openStore(process.argv[2], {
  debounceMs: 0,
  // ~40 MB per write, so a write takes long enough for a SIGKILL to land inside it (the whole point of this test)
  produce: (() => { let n = 0; return () => JSON.stringify({ v: 1, n: ++n, pad: 'x'.repeat(40_000_000), end: 'complete' }); })(),
});
if (!store) process.exit(3);
setInterval(() => store.mark('meta.json'), 1); // there is always a write waiting
console.log('started');
