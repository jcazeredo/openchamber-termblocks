// A tiny full-screen program for the smoke test (and for trying the panel by hand): prints a line, enters the alternate screen, draws its size and
// every key it receives as hex, redraws on a resize, and leaves on "q". Options:  --die  = never leave: the process is killed (SIGKILL) on "d"
// usage: node altprog.mjs [--die] [--long] [--reenter] [--query]
//   long: keeps drawing frames until a key arrives;  reenter: draws a big screen, and on "r" leaves the alternate screen and enters it AGAIN at once (a new screen);
//   query: asks the terminal DA and CPR once after entering and shows how many answers came back (DA: n CPR: n) instead of counting them as keys
import process from 'node:process';

const E = '\x1b';
const die = process.argv.includes('--die');
const long = process.argv.includes('--long');
const reenter = process.argv.includes('--reenter');
const query = process.argv.includes('--query');
const answers = { da: 0, cpr: 0 };
const out = (s) => process.stdout.write(s);
let keys = [];
let big = reenter;
let second = false; // after the re-entry the new screen says so on every redraw
const draw = () => {
  out(`${E}[H${E}[2J${E}[1mALT-SCREEN ${process.stdout.columns}x${process.stdout.rows}${E}[0m\r\n`);
  out(`${E}[31mred${E}[0m ${E}[38;5;12mblue${E}[0m\r\nKEYS: ${keys.slice(-12).join(' ')}${query ? ` DA: ${answers.da} CPR: ${answers.cpr}` : ''}\r\n`);
  if (reenter && big) out(`BIG ${'.'.repeat(30000)}\r\n`);
  if (second) out(`SCREEN-TWO\r\n`);
};
out('BEFORE-ALT\r\n');
if (process.stdin.isTTY) process.stdin.setRawMode(true);
out(`${E}[?25l${E}[?1049h`);
draw();
if (query) out(`${E}[c${E}[6n`);
process.stdout.on('resize', draw);
let n = 0;
if (long) setInterval(() => { n++; out(`${E}[5;1Hframe ${n}`); }, 5);
process.stdin.on('data', (b) => {
  const s = b.toString('latin1');
  if (query) { const da = s.match(/\x1b\[\?[\d;]*c/g); const cpr = s.match(/\x1b\[\d+;\d+R/g); if (da || cpr) { answers.da += da?.length ?? 0; answers.cpr += cpr?.length ?? 0; draw(); return; } }
  if (reenter && s === 'r') { big = false; second = true; out(`${E}[?1049l${E}[?1049h`); draw(); return; }
  if (s === 'q') { out(`${E}[?25h${E}[?1049l`); out('AFTER-ALT\r\n'); process.exit(0); }
  if (die && s === 'd') process.kill(process.pid, 'SIGKILL');
  keys.push([...b].map((x) => x.toString(16).padStart(2, '0')).join(''));
  draw();
});
