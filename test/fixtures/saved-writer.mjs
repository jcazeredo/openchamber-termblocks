// Child process for the kill -9 test of the saved commands: fills the list (200 commands of ~7500 characters, a file of ~1.5 MB) and then keeps
// updating them through the real service code, one after the other, until it is killed.
// usage: node saved-writer.mjs <data dir>
import { createSavedService } from '../../src/service/saved.ts';

const svc = createSavedService({ dataDir: process.argv[2], debounceMs: 0 });
const big = (n) => `echo ${n} ` + 'x'.repeat(7400);
console.log('started');
let n = 0;
for (;;) {
  const list = svc.list().commands;
  if (list.length < 200) await svc.save({ name: `cmd ${list.length}`, command: big(++n) });
  else await svc.save({ id: list[n++ % list.length].id, name: `cmd ${n}`, command: big(n) });
}
